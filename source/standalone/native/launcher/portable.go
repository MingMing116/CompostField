// The published executable contains the data ZIP and runs the existing server in
// this process. Build-time digests bind both the payload and every cached file.
package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

var expectedPayloadSHA string // set by the release builder via -ldflags -X
var expectedFileHashes string

const sfxMagic = "COMPOST-SFX-V1!!"
const sfxVersion = "v3.8.2"
const footerSize int64 = int64(8 + sha256.Size + len(sfxMagic))

type packagedFile struct {
	entry  *zip.File
	digest []byte
}
type payloadFiles struct {
	files map[string]packagedFile
	dirs  map[string]bool
}

func validMember(name string) bool {
	if !fs.ValidPath(name) || !utf8.ValidString(name) || name == "." || strings.ContainsAny(name, "\\:<>|\"?*") {
		return false
	}
	for _, s := range strings.Split(name, "/") {
		if strings.HasSuffix(s, ".") || strings.HasSuffix(s, " ") {
			return false
		}
		for _, r := range s {
			if r < 32 || r == 127 {
				return false
			}
		}
		device := strings.ToUpper(strings.SplitN(s, ".", 2)[0])
		switch device {
		case "COM0", "LPT0", "CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$", "CLOCK$":
			return false
		}
		if (strings.HasPrefix(device, "COM") || strings.HasPrefix(device, "LPT")) && len([]rune(device)) == 4 {
			if strings.ContainsRune("123456789¹²³", []rune(device)[3]) {
				return false
			}
		}
	}
	return true
}
func loadPayload(f *os.File) (*payloadFiles, error) {
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	end := info.Size()
	footer := make([]byte, footerSize)
	if end <= footerSize {
		return nil, errors.New("실행 파일이 너무 짧습니다.")
	}
	if _, err = f.ReadAt(footer, end-footerSize); err != nil || string(footer[40:]) != sfxMagic {
		return nil, errors.New("실행 파일의 내장 자료를 찾을 수 없습니다. 배포 ZIP을 다시 받아 주세요.")
	}
	length := binary.LittleEndian.Uint64(footer[:8])
	if length == 0 || length > uint64(end-footerSize) || length > 2<<30 || hex.EncodeToString(footer[8:40]) != expectedPayloadSHA {
		return nil, errors.New("실행 파일의 자료 정보가 올바르지 않습니다. 배포 ZIP을 다시 받아 주세요.")
	}
	section := io.NewSectionReader(f, end-footerSize-int64(length), int64(length))
	digest := sha256.New()
	if _, err = io.Copy(digest, section); err != nil || !bytes.Equal(digest.Sum(nil), footer[8:40]) {
		return nil, errors.New("실행 파일의 자료가 손상되었습니다. 배포 ZIP을 다시 받아 주세요.")
	}
	z, err := zip.NewReader(section, int64(length))
	if err != nil {
		return nil, errors.New("내장 압축 파일을 읽을 수 없습니다.")
	}
	hashes, err := base64.RawStdEncoding.DecodeString(expectedFileHashes)
	if err != nil || len(z.File) == 0 || len(z.File) > 4096 || len(hashes) != len(z.File)*sha256.Size {
		return nil, errors.New("내장 자료 목록을 확인할 수 없습니다.")
	}
	p := &payloadFiles{files: make(map[string]packagedFile), dirs: make(map[string]bool)}
	// Reject case-insensitive name collisions and file/directory collisions
	// on all build hosts, including when testing a Windows payload on Linux.
	seen := make(map[string]string)
	var size uint64
	for i, e := range z.File {
		name := e.Name
		if !validMember(name) || !e.Mode().IsRegular() || e.UncompressedSize64 > 2<<30 || size+e.UncompressedSize64 > 2<<30 {
			return nil, errors.New("내장 자료에 허용되지 않은 경로나 크기가 있습니다.")
		}
		size += e.UncompressedSize64
		lower := strings.ToLower(name)
		if _, ok := seen[lower]; ok {
			return nil, errors.New("내장 자료 경로가 중복되었습니다.")
		}
		seen[lower] = name
		p.files[name] = packagedFile{e, hashes[i*sha256.Size : (i+1)*sha256.Size]}
		for dir := path.Dir(name); dir != "."; dir = path.Dir(dir) {
			key := strings.ToLower(dir)
			if old, ok := seen[key]; ok && (old != dir || !p.dirs[dir]) {
				return nil, errors.New("내장 자료 폴더가 중복되었습니다.")
			}
			seen[key] = dir
			p.dirs[dir] = true
		}
	}
	return p, nil
}
func regularDigest(location string, entry packagedFile) bool {
	st, err := os.Lstat(location)
	if err != nil || !st.Mode().IsRegular() || uint64(st.Size()) != entry.entry.UncompressedSize64 {
		return false
	}
	f, err := os.Open(location)
	if err != nil {
		return false
	}
	defer f.Close()
	h := sha256.New()
	_, err = io.Copy(h, f)
	return err == nil && bytes.Equal(h.Sum(nil), entry.digest)
}
func (p *payloadFiles) validCache(root string) bool {
	seen := 0
	err := filepath.WalkDir(root, func(at string, item fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, at)
		if err != nil {
			return err
		}
		name := filepath.ToSlash(rel)
		if name == "." {
			if !item.IsDir() {
				return fs.ErrInvalid
			}
			return nil
		}
		if item.IsDir() && p.dirs[name] {
			return nil
		}
		file, ok := p.files[name]
		if !ok || !regularDigest(at, file) {
			return fs.ErrInvalid
		}
		seen++
		return nil
	})
	return err == nil && seen == len(p.files)
}
func (p *payloadFiles) extract(root string) error {
	for name, v := range p.files {
		target := filepath.Join(root, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(target), 0700); err != nil {
			return err
		}
		if err := extractOne(target, v); err != nil {
			return err
		}
	}
	return nil
}
func extractOne(target string, v packagedFile) error {
	r, err := v.entry.Open()
	if err != nil {
		return err
	}
	defer r.Close()
	perm := fs.FileMode(0600)
	if v.entry.Mode().Perm()&0111 != 0 {
		perm = 0700
	}
	f, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, perm)
	if err != nil {
		return err
	}
	h := sha256.New()
	count, err := io.Copy(io.MultiWriter(f, h), io.LimitReader(r, int64(v.entry.UncompressedSize64)+1))
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	if count != int64(v.entry.UncompressedSize64) || !bytes.Equal(h.Sum(nil), v.digest) {
		return errors.New("내장 자료의 지문이 일치하지 않습니다.")
	}
	return nil
}
func existingGeneration(versionDir string) string {
	b, err := os.ReadFile(filepath.Join(versionDir, "active"))
	if err != nil || len(b) > 64 {
		return ""
	}
	name := strings.TrimSpace(string(b))
	if !strings.HasPrefix(name, "data-") || len(name) <= 5 {
		return ""
	}
	for _, c := range name[5:] {
		if c < '0' || c > '9' {
			return ""
		}
	}
	return filepath.Join(versionDir, name)
}
func sameUserDirectory(dir string) error {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	st, err := os.Lstat(dir)
	if err != nil {
		return err
	}
	if !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
		return errors.New("앱 캐시 폴더가 올바르지 않습니다.")
	}
	return nil
}
func portableRoot(self string) (string, error) {
	if expectedPayloadSHA == "" {
		return filepath.Dir(self), nil
	}
	f, err := os.Open(self)
	if err != nil {
		return "", err
	}
	defer f.Close()
	p, err := loadPayload(f)
	if err != nil {
		return "", err
	}
	base, err := os.UserCacheDir()
	if err != nil {
		return "", err
	}
	appRoot := filepath.Join(base, "CompostCalculator")
	releases := filepath.Join(appRoot, "releases")
	versionDir := filepath.Join(releases, sfxVersion+"-"+expectedPayloadSHA)
	for _, dir := range []string{appRoot, releases, versionDir} {
		if err = sameUserDirectory(dir); err != nil {
			return "", err
		}
	}
	gate, err := lockCache(filepath.Join(versionDir, "prepare.lock"))
	if err != nil {
		return "", err
	}
	defer gate.Close()
	if generation := existingGeneration(versionDir); generation != "" && p.validCache(generation) {
		return generation, nil
	}
	fmt.Println("퇴비 비교실 자료를 준비하고 있습니다. 첫 실행에는 잠시 시간이 걸립니다.")
	// All paths are made under a new private directory. A running instance can
	// keep a previous generation open while another repairs its damaged cache.
	// Under this lock, private staging directories can only come from an
	// interrupted extraction. They have never been published to another process.
	children, err := os.ReadDir(versionDir)
	if err != nil {
		return "", err
	}
	for _, entry := range children {
		if strings.HasPrefix(entry.Name(), ".preparing-") {
			if err = os.RemoveAll(filepath.Join(versionDir, entry.Name())); err != nil {
				return "", err
			}
		}
	}
	stage, err := os.MkdirTemp(versionDir, ".preparing-")
	if err != nil {
		return "", err
	}
	ok := false
	defer func() {
		if !ok {
			_ = os.RemoveAll(stage)
		}
	}()
	if err = p.extract(stage); err != nil {
		return "", err
	}
	// Save the generation only after validating every extracted byte. The
	// exclusive OS lock is automatically released if preparation is interrupted.
	generation := filepath.Join(versionDir, "data-"+strings.TrimPrefix(filepath.Base(stage), ".preparing-"))
	if _, e := os.Lstat(generation); !os.IsNotExist(e) {
		return "", errors.New("캐시 폴더를 새로 만들 수 없습니다. 다시 실행해 주세요.")
	}
	if err = os.Rename(stage, generation); err != nil {
		return "", err
	}
	stage = generation
	marker, err := os.CreateTemp(versionDir, "active-")
	if err != nil {
		return "", err
	}
	name := marker.Name()
	defer os.Remove(name)
	if _, err = io.WriteString(marker, filepath.Base(stage)+"\n"); err != nil {
		marker.Close()
		return "", err
	}
	if err = marker.Close(); err != nil {
		return "", err
	}
	if err = os.Rename(name, filepath.Join(versionDir, "active")); err != nil {
		return "", err
	}
	ok = true
	return stage, nil
}
