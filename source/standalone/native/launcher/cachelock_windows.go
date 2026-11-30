package main

import (
	"os"
	"runtime"
	"syscall"
	"unsafe"
)

func lockCache(path string) (*os.File, error) {
	f, err := os.OpenFile(path, os.O_RDWR|os.O_CREATE, 0600)
	if err != nil {
		return nil, err
	}
	var overlapped syscall.Overlapped
	ok, _, callErr := kernel.NewProc("LockFileEx").Call(f.Fd(), 2, 0, 1, 0, uintptr(unsafe.Pointer(&overlapped)))
	if ok == 0 && callErr == syscall.Errno(997) {
		var count uint32
		ok, _, callErr = kernel.NewProc("GetOverlappedResult").Call(f.Fd(), uintptr(unsafe.Pointer(&overlapped)), uintptr(unsafe.Pointer(&count)), 1)
	}
	runtime.KeepAlive(&overlapped)
	if ok == 0 {
		f.Close()
		return nil, callErr
	}
	return f, nil
}
