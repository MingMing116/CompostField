package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"
)

func testPayload(t *testing.T, names []string) (self string, footer int64) {
	t.Helper()
	var data bytes.Buffer
	z := zip.NewWriter(&data)
	var members []byte
	for _, name := range names {
		entry, err := z.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		_, err = entry.Write([]byte("original"))
		if err != nil {
			t.Fatal(err)
		}
		sum := sha256.Sum256([]byte("original"))
		members = append(members, sum[:]...)
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(data.Bytes())
	oldHash, oldFiles := expectedPayloadSHA, expectedFileHashes
	expectedPayloadSHA = hex.EncodeToString(sum[:])
	expectedFileHashes = base64.RawStdEncoding.EncodeToString(members)
	t.Cleanup(func() { expectedPayloadSHA, expectedFileHashes = oldHash, oldFiles })
	stub := []byte("fixture")
	buf := bytes.NewBuffer(append(append([]byte{}, stub...), data.Bytes()...))
	if err := binary.Write(buf, binary.LittleEndian, uint64(data.Len())); err != nil {
		t.Fatal(err)
	}
	buf.Write(sum[:])
	buf.WriteString(sfxMagic)
	self = filepath.Join(t.TempDir(), "app")
	if err := os.WriteFile(self, buf.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	return self, int64(len(stub))
}
func TestPortableValidatesAndRepairs(t *testing.T) {
	cache := t.TempDir()
	t.Setenv("XDG_CACHE_HOME", cache)
	t.Setenv("LocalAppData", cache)
	self, payloadStart := testPayload(t, []string{"index.html", "assets/guide.txt"})
	first, err := portableRoot(self)
	if err != nil {
		t.Fatal(err)
	}
	second, err := portableRoot(self)
	if err != nil || first != second {
		t.Fatalf("did not reuse verified cache: %v", err)
	}
	target := filepath.Join(first, "index.html")
	if err = os.WriteFile(target, []byte("modified"), 0600); err != nil {
		t.Fatal(err)
	}
	repaired, err := portableRoot(self)
	if err != nil || repaired == first {
		t.Fatalf("did not repair: %v", err)
	}
	b, err := os.ReadFile(filepath.Join(repaired, "index.html"))
	if err != nil || string(b) != "original" {
		t.Fatal("incorrect repaired content")
	}
	f, err := os.OpenFile(self, os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.WriteAt([]byte{'X'}, payloadStart); err != nil {
		f.Close()
		t.Fatal(err)
	}
	f.Close()
	if _, err = portableRoot(self); err == nil {
		t.Fatal("accepted changed archive despite release pin")
	}
}
func TestPortableRejectsUnsafeNames(t *testing.T) {
	for _, names := range [][]string{{"../file"}, {"C:/file"}, {"assets/a:b"}, {"../a"}, {"CON.txt"}, {"a/file", "a"}, {"index.html", "INDEX.HTML"}} {
		t.Run(names[0], func(t *testing.T) {
			self, _ := testPayload(t, names)
			f, err := os.Open(self)
			if err != nil {
				t.Fatal(err)
			}
			defer f.Close()
			if _, err = loadPayload(f); err == nil {
				t.Fatalf("accepted unsafe names %v", names)
			}
		})
	}
}
