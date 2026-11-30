package main

import (
	"os/exec"
	"syscall"
)

func configureChild(c *exec.Cmd)           { c.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGKILL} }
func ownChild(c *exec.Cmd) (func(), error) { return func() {}, nil }

func windowsEngine() string { return "llama-server.exe" }
