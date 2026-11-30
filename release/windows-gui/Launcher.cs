using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        bool first;
        using (var instance = new Mutex(true, @"Local\CompostFieldDesktop-v1", out first))
        {
            if (!first)
            {
                var window = Native.FindWindow(null, "퇴비비교실");
                if (window != IntPtr.Zero)
                {
                    if (Native.IsIconic(window)) Native.ShowWindow(window, 9);
                    Native.SetForegroundWindow(window);
                }
                return;
            }
            try
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                using (var window = new LauncherWindow()) Application.Run(window);
            }
            finally { instance.ReleaseMutex(); }
        }
    }
}

internal sealed class LauncherWindow : Form
{
    private readonly Label heading = new Label();
    private readonly Label detail = new Label();
    private readonly ProgressBar progress = new ProgressBar();
    private readonly TextBox address = new TextBox();
    private readonly Button open = new Button();
    private readonly Button close = new Button();
    private readonly CancellationTokenSource cancel = new CancellationTokenSource();
    private bool finished;
    private bool closing;
    private Uri browserAddress;

    internal LauncherWindow()
    {
        Text = "퇴비비교실";
        Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font("Malgun Gothic", 10f);
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(508, 266);
        BackColor = Color.White;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;

        var brand = new Label { Text = "퇴비비교실", ForeColor = Color.FromArgb(33, 107, 73),
            Font = new Font(Font, FontStyle.Bold), AutoSize = true, Location = new Point(25, 18) };
        heading.SetBounds(24, 49, 466, 43);
        heading.Font = new Font("Malgun Gothic", 17f, FontStyle.Bold);
        heading.ForeColor = Color.FromArgb(30, 46, 39);
        heading.Text = "프로그램을 실행하고 있습니다";
        detail.SetBounds(26, 98, 456, 54);
        detail.ForeColor = Color.FromArgb(65, 77, 70);
        detail.Text = "내장 자료를 확인하고 있습니다. 잠시 기다려 주세요.";
        progress.SetBounds(26, 155, 456, 18);
        progress.Style = ProgressBarStyle.Marquee;
        progress.MarqueeAnimationSpeed = 28;
        progress.AccessibleName = "준비 진행률";
        address.SetBounds(26, 150, 456, 32);
        address.ReadOnly = true;
        address.Visible = false;
        address.BackColor = Color.White;
        address.AccessibleName = "이 PC의 퇴비비교실 주소";

        close.SetBounds(363, 204, 119, 40);
        close.Text = "프로그램 종료";
        close.Click += delegate { Close(); };
        open.SetBounds(219, 204, 132, 40);
        open.Text = "브라우저 열기";
        open.Visible = false;
        open.BackColor = Color.FromArgb(28, 97, 68);
        open.ForeColor = Color.White;
        open.FlatStyle = FlatStyle.Flat;
        open.FlatAppearance.BorderSize = 0;
        open.Click += delegate { OpenBrowser(); };
        Controls.AddRange(new Control[] { brand, heading, detail, progress, address, open, close });
        Shown += delegate {
            var worker = new Thread(Serve) { IsBackground = true };
            worker.Start();
        };
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!finished && e.CloseReason != CloseReason.WindowsShutDown &&
            e.CloseReason != CloseReason.TaskManagerClosing)
        {
            e.Cancel = true;
            if (!closing)
            {
                closing = true;
                cancel.Cancel();
                heading.Text = "프로그램을 종료하고 있습니다";
                detail.Text = "열려 있는 퇴비비교실 연결을 정리합니다.";
                open.Enabled = close.Enabled = false;
                address.Visible = false;
                Waiting();
            }
        }
        base.OnFormClosing(e);
    }

    private void Post(Action action)
    {
        try { BeginInvoke(action); }
        catch (InvalidOperationException) { /* Window was closed during OS shutdown. */ }
    }

    private void Waiting()
    {
        progress.Visible = true;
        progress.Style = ProgressBarStyle.Marquee;
        progress.MarqueeAnimationSpeed = 28;
    }

    private void Report(string message, int percent)
    {
        Post(delegate {
            if (closing) return;
            detail.Text = message;
            if (percent < 0) Waiting();
            else
            {
                progress.Style = ProgressBarStyle.Continuous;
                progress.Value = Math.Min(100, percent);
            }
        });
    }

    private void OpenBrowser()
    {
        if (browserAddress == null) return;
        try { Process.Start(new ProcessStartInfo(browserAddress.AbsoluteUri) { UseShellExecute = true }); }
        catch (Exception)
        {
            detail.Text = "기본 브라우저를 열 수 없습니다. 아래 주소를 복사해 브라우저 주소창에 붙여넣으세요.";
        }
    }

    private void Serve()
    {
        string failure = null;
        try
        {
            var token = cancel.Token;
            string data = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "data");
            using (var executable = Distribution.Prepare(data, Report, token))
            using (var host = new EngineHost(executable.Name))
            {
                Report("내장 자료를 준비하고 있습니다. 처음 실행할 때는 조금 더 걸립니다.", -1);
                Uri url = host.WaitUntilReady(token);
                token.ThrowIfCancellationRequested();
                Post(delegate {
                    if (closing) return;
                    browserAddress = url;
                    heading.Text = "퇴비비교실이 실행 중입니다";
                    detail.Text = "브라우저에서 퇴비비교실을 이용하세요. 이 창을 닫으면 프로그램이 종료됩니다.";
                    address.Text = url.AbsoluteUri;
                    progress.Visible = false;
                    address.Visible = open.Visible = true;
                    OpenBrowser();
                });
                while (!token.WaitHandle.WaitOne(180))
                    if (host.HasExited) throw new IOException("프로그램이 종료되었습니다. 다시 실행해 주세요.");
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { failure = ex.Message; }
        finally
        {
            Post(delegate {
                finished = true;
                if (closing || failure == null) { Close(); return; }
                heading.Text = "프로그램을 열 수 없습니다";
                detail.Text = failure;
                open.Visible = progress.Visible = address.Visible = false;
                close.Text = "닫기";
            });
        }
    }
}

internal static class Distribution
{
    private const long Size = 361436724;
    private const string Expected = "E024E222812EAF04398B2545234472C6678DDAEAFF7429D9C07C448497BA0148";
    private const int PartCount = 11;

    private static void CopyAndHash(Stream source, Stream target, HashAlgorithm sha, byte[] buffer,
                                    ref long total, ref int last, Action<string, int> report,
                                    CancellationToken token)
    {
        string message = target == null ? "프로그램 파일을 확인하고 있습니다." : "프로그램 파일을 준비하고 있습니다.";
        int n;
        while ((n = source.Read(buffer, 0, buffer.Length)) > 0)
        {
            token.ThrowIfCancellationRequested();
            total += n;
            if (total > Size) throw new IOException("자료 크기가 다릅니다. ZIP을 다시 받아 모두 추출해 주세요.");
            if (target != null) target.Write(buffer, 0, n);
            sha.TransformBlock(buffer, 0, n, buffer, 0);
            int percent = (int)(100 * total / Size);
            if (last == percent) continue;
            report(message + "  " + percent + "%", percent);
            last = percent;
        }
    }

    private static bool Complete(HashAlgorithm sha, long total)
    {
        sha.TransformFinalBlock(new byte[0], 0, 0);
        return total == Size && BitConverter.ToString(sha.Hash).Replace("-", "") == Expected;
    }

    private static FileStream VerifiedRuntime(string path, Action<string, int> report, CancellationToken token)
    {
        FileStream input;
        try { input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read); }
        catch (FileNotFoundException) { return null; }
        bool valid = false;
        try
        {
            if (input.Length != Size) return null;
            long total = 0;
            int last = -1;
            using (var sha = SHA256.Create())
            {
                CopyAndHash(input, null, sha, new byte[1024 * 1024], ref total, ref last, report, token);
                valid = Complete(sha, total);
            }
            // Keep this exact file open, denying writes and replacement up to and through launch.
            return valid ? input : null;
        }
        finally { if (!valid) input.Dispose(); }
    }

    internal static FileStream Prepare(string data, Action<string, int> report, CancellationToken token)
    {
        if (!Directory.Exists(data)) throw new IOException("자료 폴더가 없습니다. 내려받은 ZIP을 모두 추출한 뒤 실행해 주세요.");
        string cache = Path.Combine(data, "runtime-v3.8.2.exe");
        var cached = VerifiedRuntime(cache, report, token);
        if (cached != null) return cached;

        // The per-session mutex covers this deterministic staging name. A stopped preparation
        // leaves at most one partial file per session, reclaimed on the next repair attempt.
        string temp;
        using (var process = Process.GetCurrentProcess())
            temp = Path.Combine(data, ".preparing-session-" + process.SessionId.ToString(CultureInfo.InvariantCulture) + ".tmp");
        bool ownsTemp = false;
        try
        {
            File.Delete(temp);
            using (var target = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            using (var sha = SHA256.Create())
            {
                ownsTemp = true;
                long total = 0;
                int last = -1;
                byte[] buffer = new byte[1024 * 1024];
                for (int i = 0; i < PartCount; i++)
                {
                    string part = Path.Combine(data, "part." + i.ToString("D3", CultureInfo.InvariantCulture));
                    if (!File.Exists(part)) throw new IOException("자료 파일이 없습니다. ZIP을 모두 추출한 뒤 실행해 주세요.");
                    using (var source = File.OpenRead(part))
                        CopyAndHash(source, target, sha, buffer, ref total, ref last, report, token);
                }
                if (!Complete(sha, total))
                    throw new IOException("자료 확인에 실패했습니다. ZIP을 다시 받아 새 폴더에 모두 추출해 주세요.");
            }
            token.ThrowIfCancellationRequested();
            // Another Windows session may have published a valid identical runtime in parallel.
            try
            {
                if (File.Exists(cache)) File.Replace(temp, cache, null);
                else File.Move(temp, cache);
            }
            catch (IOException)
            {
                cached = VerifiedRuntime(cache, report, token);
                if (cached != null) return cached;
                throw;
            }
            cached = VerifiedRuntime(cache, report, token);
            if (cached == null) throw new IOException("실행 파일을 확인할 수 없습니다. ZIP을 다시 받아 모두 추출해 주세요.");
            return cached;
        }
        catch (UnauthorizedAccessException)
        {
            throw new IOException("이 폴더에 실행 파일을 쓸 수 없습니다. 다운로드 또는 문서 폴더에 ZIP을 모두 추출해 주세요.");
        }
        finally { if (ownsTemp && File.Exists(temp)) File.Delete(temp); }
    }

}

internal sealed class EngineHost : IDisposable
{
    private readonly Process child = new Process();
    private readonly Native.Job job;
    private volatile Uri reported;
    private volatile string lastError;

    internal bool HasExited { get { return child.HasExited; } }

    internal EngineHost(string executable)
    {
        job = Native.Job.Create();
        bool started = false;
        try
        {
            child.StartInfo = new ProcessStartInfo(executable, "-no-browser") {
                UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetDirectoryName(executable),
                RedirectStandardOutput = true, RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
            };
            child.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args) {
                const string prefix = "퇴비 비교실 ";
                var line = args.Data;
                Uri url;
                if (line != null && line.StartsWith(prefix, StringComparison.Ordinal) &&
                    Uri.TryCreate(line.Substring(prefix.Length), UriKind.Absolute, out url) &&
                    url.Scheme == "http" && url.Host == "127.0.0.1" && url.Port > 0 &&
                    url.AbsolutePath == "/" && url.UserInfo == "" && url.Query == "" && url.Fragment == "")
                    reported = url;
            };
            child.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args) {
                if (!String.IsNullOrWhiteSpace(args.Data)) lastError = args.Data;
            };
            started = child.Start();
            if (!started) throw new IOException("프로그램을 시작할 수 없습니다. 다시 열어 주세요.");
            job.Attach(child);
            child.BeginOutputReadLine();
            child.BeginErrorReadLine();
        }
        catch
        {
            try { if (started && !child.HasExited) child.Kill(); }
            finally { child.Dispose(); job.Dispose(); }
            throw;
        }
    }

    internal Uri WaitUntilReady(CancellationToken token)
    {
        var timer = Stopwatch.StartNew();
        while (!token.WaitHandle.WaitOne(150))
        {
            if (child.HasExited)
            {
                child.WaitForExit();
                throw new IOException(lastError ?? "내장 프로그램이 시작되지 않았습니다. ZIP을 모두 추출한 뒤 다시 실행해 주세요.");
            }
            Uri uri = reported;
            if (uri != null && IsCalculatorReady(uri)) return uri;
            if (timer.Elapsed.TotalMinutes > 10)
                throw new IOException("자료 준비 시간이 길어지고 있습니다. 저장 공간을 확인하고 다시 실행해 주세요.");
        }
        throw new OperationCanceledException(token);
    }

    private static bool IsCalculatorReady(Uri uri)
    {
        var request = (HttpWebRequest)WebRequest.Create(uri);
        request.Proxy = null;
        request.AllowAutoRedirect = false;
        request.Timeout = request.ReadWriteTimeout = 1100;
        try
        {
            using (var response = (HttpWebResponse)request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8))
                return response.StatusCode == HttpStatusCode.OK &&
                       reader.ReadToEnd().Contains("name=\"compost-native-chat\"");
        }
        catch (WebException) { return false; }
        catch (IOException) { return false; }
    }

    public void Dispose()
    {
        job.Dispose();
        try { child.WaitForExit(3000); }
        finally { child.Dispose(); }
    }
}

internal static class Native
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    internal static extern IntPtr FindWindow(string className, string title);
    [DllImport("user32.dll")]
    internal static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")]
    internal static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")]
    internal static extern bool ShowWindow(IntPtr window, int command);

    // Closing the job also stops the model process if the desktop host is closed abruptly.
    internal sealed class Job : SafeHandleZeroOrMinusOneIsInvalid
    {
        private Job() : base(true) { }
        internal static Job Create()
        {
            var job = CreateJobObject(IntPtr.Zero, null);
            if (job.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
            try
            {
                var limits = new ExtendedLimits();
                limits.Basic.Flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
                if (!SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(typeof(ExtendedLimits))))
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                return job;
            }
            catch { job.Dispose(); throw; }
        }
        internal void Attach(Process child)
        {
            if (!AssignProcessToJobObject(this, child.Handle)) throw new Win32Exception(Marshal.GetLastWin32Error());
        }
        protected override bool ReleaseHandle() { return CloseHandle(handle); }
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct Limits
    {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr MinWorkingSet, MaxWorkingSet;
        public uint ActiveProcesses;
        public UIntPtr Affinity;
        public uint Priority, Scheduling;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct ExtendedLimits
    {
        public Limits Basic;
        public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
        public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob;
    }
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern Job CreateJobObject(IntPtr securityAttributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(Job job, int infoClass, ref ExtendedLimits limits, int length);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool AssignProcessToJobObject(Job job, IntPtr process);
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);
}
