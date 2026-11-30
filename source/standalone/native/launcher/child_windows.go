// Keep the inference process tied to the app window, including console-window close.
package main

import (
	"os/exec"
	"syscall"
	"unsafe"
)

var kernel = syscall.NewLazyDLL("kernel32.dll")

type jobAccounting struct {
	User, Job              int64
	Flags                  uint32
	_                      uint32
	WorkingMin, WorkingMax uintptr
	Active                 uint32
	_                      uint32
	Affinity               uintptr
	Priority, Scheduling   uint32
}
type ioCounters struct{ Read, Write, Other, ReadBytes, WriteBytes, OtherBytes uint64 }
type jobLimits struct {
	Basic                                          jobAccounting
	IO                                             ioCounters
	ProcessMemory, JobMemory, PeakProcess, PeakJob uintptr
}

func configureChild(c *exec.Cmd) { c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true} }
func ownChild(c *exec.Cmd) (func(), error) {
	create := kernel.NewProc("CreateJobObjectW")
	job, _, e := create.Call(0, 0)
	if job == 0 {
		return nil, e
	}
	closeJob := func() { _ = syscall.CloseHandle(syscall.Handle(job)) }
	info := jobLimits{}
	info.Basic.Flags = 0x2000 // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	ok, _, e := kernel.NewProc("SetInformationJobObject").Call(job, 9, uintptr(unsafe.Pointer(&info)), unsafe.Sizeof(info))
	if ok == 0 {
		closeJob()
		return nil, e
	}
	process, err := syscall.OpenProcess(0x0100|0x0001, false, uint32(c.Process.Pid))
	if err != nil {
		closeJob()
		return nil, err
	}
	defer syscall.CloseHandle(process)
	ok, _, e = kernel.NewProc("AssignProcessToJobObject").Call(job, uintptr(process))
	if ok == 0 {
		closeJob()
		return nil, e
	}
	return closeJob, nil
}

// Windows checks whether both processor and OS support AVX2. CPUID checks
// the supplemental instructions enabled by the optimized engine build.
func windowsEngine() string {
	avx2, _, _ := kernel.NewProc("IsProcessorFeaturePresent").Call(40)
	if avx2 != 0 {
		max, _, _, _ := cpuid(0, 0)
		if max >= 7 {
			_, _, c, _ := cpuid(1, 0)
			_, b, _, _ := cpuid(7, 0)
			const needC = (1 << 12) | (1 << 29)
			const needB = (1 << 8) | (1 << 5)
			if c&needC == needC && b&needB == needB {
				return "llama-server.exe"
			}
		}
	}
	return "llama-server-baseline.exe"
}
func cpuid(leaf, subleaf uint32) (a, b, c, d uint32)
