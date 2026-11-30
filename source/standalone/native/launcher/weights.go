// The browser and native inference share a single copy of the packaged GGUF data.
package main

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

type inventory struct {
	Size  int64    `json:"bytes"`
	Hash  string   `json:"sha256"`
	Parts []string `json:"parts"`
}

const inventoryHeader = "globalThis.CompostEmbeddedInventory="
const partHeader = "globalThis.__compostBinaryPart(\""
const partSuffix = "\");\n"

func parseInventory(root string) (inventory, error) {
	var inv inventory
	raw, err := os.ReadFile(filepath.Join(root, "llm", "inventory.js"))
	if err != nil {
		return inv, err
	}
	v := strings.TrimSpace(string(raw))
	if !strings.HasPrefix(v, inventoryHeader) || !strings.HasSuffix(v, ";") || len(raw) > 256*1024 {
		return inv, errors.New("모델 목록을 열 수 없습니다.")
	}
	err = json.Unmarshal([]byte(strings.TrimSuffix(strings.TrimPrefix(v, inventoryHeader), ";")), &inv)
	if err != nil || inv.Size <= 0 || inv.Size > 4<<30 || !regexp.MustCompile(`^[0-9a-f]{64}$`).MatchString(inv.Hash) || len(inv.Parts) < 1 || len(inv.Parts) > 1000 {
		return inv, errors.New("모델 목록의 형식이 맞지 않습니다.")
	}
	for i, name := range inv.Parts {
		if name != fmt.Sprintf("model-%03d.js", i) {
			return inv, errors.New("모델 조각 순서가 올바르지 않습니다.")
		}
	}
	return inv, nil
}

// Copy exactly the script wrapper's base64 payload without evaluating JavaScript.
func appendPart(path string, out io.Writer) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return err
	}
	payload := st.Size() - int64(len(partHeader)+len(partSuffix))
	if payload <= 0 || payload > 80<<20 {
		return errors.New("모델 조각 크기 오류")
	}
	head, tail := make([]byte, len(partHeader)), make([]byte, len(partSuffix))
	if _, err := f.ReadAt(head, 0); err != nil || string(head) != partHeader {
		return errors.New("모델 조각의 시작 부분이 손상되었습니다.")
	}
	if _, err := f.ReadAt(tail, st.Size()-int64(len(tail))); err != nil || string(tail) != partSuffix {
		return errors.New("모델 조각의 끝 부분이 손상되었습니다.")
	}
	data := io.NewSectionReader(f, int64(len(partHeader)), payload)
	_, err = io.Copy(out, base64.NewDecoder(base64.StdEncoding, data))
	return err
}

func sameModel(path string, inv inventory) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || st.Size() != inv.Size {
		return false
	}
	h := sha256.New()
	if _, err = io.Copy(h, f); err != nil {
		return false
	}
	return hex.EncodeToString(h.Sum(nil)) == inv.Hash
}

func unpackModel(ctx context.Context, root string, inv inventory) (string, error) {
	dir, err := os.UserCacheDir()
	if err != nil {
		dir = os.TempDir()
	}
	dir = filepath.Join(dir, "CompostCalculator", "models", inv.Hash)
	if err = os.MkdirAll(dir, 0700); err != nil {
		return "", err
	}
	path := filepath.Join(dir, "model.gguf")
	if sameModel(path, inv) {
		return path, nil
	}
	f, err := os.CreateTemp(dir, "unpack-*.tmp")
	if err != nil {
		return "", err
	}
	temp := f.Name()
	defer os.Remove(temp)
	defer f.Close()
	hash := sha256.New()
	out := io.MultiWriter(f, hash)
	for _, name := range inv.Parts {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		if err = appendPart(filepath.Join(root, "llm", name), out); err != nil {
			return "", err
		}
	}
	st, err := f.Stat()
	if err != nil || st.Size() != inv.Size || hex.EncodeToString(hash.Sum(nil)) != inv.Hash {
		return "", errors.New("모델 지문이 일치하지 않습니다.")
	}
	if err = f.Close(); err != nil {
		return "", err
	}
	if err = os.Rename(temp, path); err != nil && !sameModel(path, inv) {
		return "", err
	}
	return path, nil
}
