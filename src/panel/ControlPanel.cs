using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal sealed partial class ControlPanel : Form
{
    private readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    private readonly Label qqState = new Label(), petState = new Label(), notice = new Label();
    private readonly List<Button> actions = new List<Button>();
    private readonly System.Windows.Forms.Timer poll = new System.Windows.Forms.Timer();
    private readonly NotifyIcon tray = new NotifyIcon();
    private bool busy, refreshing, exiting;
    private Button qqOn, qqOff, petOn, petOff, greet;
    private string lastWarning = "";
    private readonly Color ink = Color.FromArgb(31, 40, 61), pink = Color.FromArgb(83, 66, 177);

    public ControlPanel()
    {
        SuspendLayout();
        BuildInterface();

        tray.Icon = Icon; tray.Text = "Deepseek Harness 控制面板"; tray.Visible = true;
        ContextMenuStrip menu = new ContextMenuStrip();
        menu.Items.Add("显示控制面板", null, delegate { Restore(); });
        menu.Items.Add("退出面板（保留服务）", null, delegate { exiting = true; Close(); });
        tray.ContextMenuStrip = menu; tray.DoubleClick += delegate { Restore(); };
        poll.Interval = 5000; poll.Tick += async delegate { await RefreshStatus(); };
        Shown += async delegate { poll.Start(); await RefreshStatus(); };
        FormClosing += delegate(object sender, FormClosingEventArgs e) {
            if (!exiting && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Hide(); }
            else { poll.Stop(); logView.Stop(); tray.Visible = false; tray.Dispose(); }
        };
        ResumeLayout(false);
    }
    private void Restore() { Show(); WindowState = FormWindowState.Normal; Activate(); }
    private Label LabelAt(Control parent, string text, int x, int y, int width, int height) {
        Label label = new Label(); label.Text = text; label.SetBounds(x, y, width, height); parent.Controls.Add(label); return label;
    }
    private Button PlainButton(Control parent, string text, int x, int y) {
        Button button = new Button(); button.Text = text; button.SetBounds(x, y, 112, 36);
        button.FlatStyle = FlatStyle.Flat; button.FlatAppearance.BorderColor = Color.FromArgb(211, 218, 232);
        button.BackColor = Color.White; button.ForeColor = ink; button.Cursor = Cursors.Hand; parent.Controls.Add(button); return button;
    }
    private Button ActionButton(Control parent, string text, int x, int y, string command) {
        Button button = PlainButton(parent, text, x, y); actions.Add(button);
        if (command.EndsWith("start")) {
            button.BackColor = pink; button.ForeColor = Color.White; button.FlatAppearance.BorderSize = 0;
            button.EnabledChanged += delegate { button.BackColor = button.Enabled ? pink : surface; };
        }
        button.Click += async delegate { await RunAction(command); }; return button;
    }
    private void OpenFolder(string name) {
        string path = Path.Combine(root, name); Directory.CreateDirectory(path);
        Process.Start(new ProcessStartInfo("explorer.exe", "\"" + path + "\"") { UseShellExecute = true });
    }
    private Dictionary<string, object> Call(string command, string input = null) {
        string node = Path.Combine(root, ".tools", "node", "node.exe");
        string script = Path.Combine(root, "scripts", "dashboard.mjs");
        if (!File.Exists(node) || !File.Exists(script)) throw new Exception("请将面板放在项目根目录，保留 .tools 和 scripts 文件夹。");
        ProcessStartInfo start = new ProcessStartInfo(node, "\"" + script + "\" " + command);
        start.WorkingDirectory = root; start.UseShellExecute = false; start.CreateNoWindow = true;
        start.RedirectStandardOutput = true; start.RedirectStandardError = true;
        start.RedirectStandardInput = input != null;
        start.StandardOutputEncoding = Encoding.UTF8; start.StandardErrorEncoding = Encoding.UTF8;
        using (Process process = Process.Start(start)) {
            Task<string> output = process.StandardOutput.ReadToEndAsync();
            Task<string> errors = process.StandardError.ReadToEndAsync();
            if(input!=null) { process.StandardInput.Write(input); process.StandardInput.Close(); }
            process.WaitForExit(); Task.WaitAll(output, errors);
            try { return new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(output.Result.Trim()); }
            catch { throw new Exception("服务控制未返回有效结果，请查看项目日志。"); }
        }
    }
    private string Value(Dictionary<string, object> data, string key) { object value; return data.TryGetValue(key, out value) ? Convert.ToString(value) : ""; }
    private async Task ShowBiliAccount() {
        Dictionary<string,object> mode;
        try { mode = await Task.Run(()=>Call("bili-mode")); } catch(Exception error) { notice.Text=error.Message; return; }
        if (IsDisposed) return;
        bool hasApp=String.Equals(Value(mode,"hasApp"),"True",StringComparison.OrdinalIgnoreCase);
        using(Form dialog = new Form()) {
            dialog.Text = "B 站账号管理"; dialog.StartPosition = FormStartPosition.CenterParent;
            dialog.Font = Font; dialog.ClientSize = new Size(540,hasApp?360:202);
            dialog.FormBorderStyle = FormBorderStyle.FixedDialog; dialog.MaximizeBox = false;
            Label label = LabelAt(dialog,Value(mode,"message"),15,12,510,74);
            var captions = new List<string>{"注册 / 登录","个人资料","创作中心","目标账号空间"};
            var commands = new List<string>{"bili-login","bili-profile","bili-studio","bili-space"};
            if(hasApp) { captions.AddRange(new[]{"授权给 DSH","核验并绑定"}); commands.AddRange(new[]{"bili-auth","bili-check"}); }
            for(int i=0;i<commands.Count;i++) {
                string action=commands[i];
                Button button=PlainButton(dialog,captions[i],16+(i%3)*168,92+(i/3)*47);
                button.Width=152;
                button.Click += async delegate {
                    if(!dialog.Enabled) return;
                    dialog.Enabled=false;
                    try {
                        var data=await Task.Run(()=>Call(action));
                        if(dialog.IsDisposed) return;
                        label.Text=Value(data,"message");
                        if(!String.Equals(Value(data,"ok"),"True",StringComparison.OrdinalIgnoreCase)) return;
                        string url=Value(data,"url");
                        if(action!="bili-check") {
                            Uri target;
                            if(Uri.TryCreate(url,UriKind.Absolute,out target) && target.Scheme=="https" &&
                                Array.IndexOf(new[]{"passport.bilibili.com","account.bilibili.com","member.bilibili.com","space.bilibili.com"},target.Host)>=0)
                                Process.Start(new ProcessStartInfo(url){UseShellExecute=true});
                            return;
                        }
                        string id=Value(data,"openId");
                        if(String.Equals(Value(data,"verified"),"True",StringComparison.OrdinalIgnoreCase) ||
                            !System.Text.RegularExpressions.Regex.IsMatch(id,@"\A[A-Za-z0-9_-]{1,128}\z")) return;
                        if(MessageBox.Show(dialog,"B 站返回的账号是「"+Value(data,"name")+"」。\n"+Value(data,"target")+"\n确认这是要交给大肥鱼的账号吗？",
                            "绑定 B 站账号",MessageBoxButtons.YesNo,MessageBoxIcon.Question)==DialogResult.Yes) {
                            var bound=await Task.Run(()=>Call("bili-bind "+id));
                            if(!dialog.IsDisposed) label.Text=Value(bound,"message");
                        }
                    } catch(Exception error) { if(!dialog.IsDisposed) label.Text=error.Message; }
                    finally { if(!dialog.IsDisposed) dialog.Enabled=true; }
                };
            }
            if(!hasApp) { dialog.ShowDialog(this); return; }
            LabelAt(dialog,"授权完成后，把浏览器地址栏里的完整回调地址粘贴在这里。",16,201,510,35);
            TextBox redirect=new TextBox(); redirect.SetBounds(16,244,503,32);
            redirect.UseSystemPasswordChar=true; dialog.Controls.Add(redirect);
            Button finish=PlainButton(dialog,"完成授权",17,293);
            finish.Click+=async delegate {
                string input=redirect.Text.Trim(); if(input.Length==0) { label.Text="请先粘贴回调地址。"; return; }
                redirect.Clear(); dialog.Enabled=false;
                try { var result=await Task.Run(()=>Call("bili-callback",input)); if(!dialog.IsDisposed) label.Text=Value(result,"message"); }
                catch(Exception error) { if(!dialog.IsDisposed) label.Text=error.Message; }
                finally { if(!dialog.IsDisposed) dialog.Enabled=true; }
            };
            dialog.ShowDialog(this);
        }
    }
    private async Task RunAction(string command) {
        if (busy) return; busy = true; foreach (Button button in actions) button.Enabled = false;
        notice.Text = command == "greet" ? "DeepSeek 正在生成问候并发送，请稍候…" : command.Contains("stop") ? "正在安全停止，若正在回复，会等待它完成收尾…" : "正在处理，首次打开桌宠可能需要几十秒…";
        try {
            Dictionary<string, object> data = await Task.Run(() => Call(command));
            notice.Text = Value(data, "message");
            string url = Value(data, "url"); Uri target;
            if (Value(data,"ok").Equals("True", StringComparison.OrdinalIgnoreCase) && Uri.TryCreate(url, UriKind.Absolute, out target) && target.Scheme == "http" && target.Host == "127.0.0.1") Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        } catch (Exception error) { notice.Text = error.Message; }
        finally { busy = false; foreach (Button button in actions) button.Enabled = true; }
        await RefreshStatus();
    }
    private async Task RefreshStatus() {
        if (busy || refreshing || IsDisposed) return; refreshing = true;
        try {
            Dictionary<string, object> data = await Task.Run(() => Call("status"));
            if(IsDisposed) return;
            if (!Value(data,"ok").Equals("True", StringComparison.OrdinalIgnoreCase)) throw new Exception(Value(data,"message"));
            ApplyStatus(data);
        } catch (Exception error) {
            if(!IsDisposed) {
                statusUpdated.Text = "状态更新失败";
                statusUpdated.ForeColor = warningColor;
                notice.Text = error.Message;
            }
        }
        finally { refreshing = false; }
    }
    private void ApplyStatus(Dictionary<string, object> data) {
            string qq = Value(data,"qq"), pet = Value(data,"pet"), desktop = Value(data,"desktop");
            string warning = Value(data,"accountWarning");
            if(warning.Length > 0) { notice.Text = warning; if(warning != lastWarning) { lastWarning = warning; tray.ShowBalloonTip(10000,"QQ 账号不匹配",warning,ToolTipIcon.Error); MessageBox.Show(this,warning,"QQ 账号不匹配",MessageBoxButtons.OK,MessageBoxIcon.Warning); } } else { lastWarning = ""; }
            string account = Value(data,"accountId");
            SetBadge(qqState, warning.Length > 0 ? "账号异常" : qq == "connected" ? "已连接" : qq == "waiting" ? "等待登录或重连" : qq == "starting" ? "正在启动" : "已停用",
                qq == "connected" && warning.Length == 0, warning.Length > 0 || qq == "starting" || qq == "waiting");
            qqDetail.Text = (account.Length > 0 ? "已核验 QQ " + (account.Length > 4 ? "…" + account.Substring(account.Length-4) : account) : "尚未核验 QQ 账号") +
                (Value(data,"napcat") == "True" ? "  ·  NapCat 在线" : "  ·  NapCat 未启动");
            SetBadge(petState, pet == "shown" ? "正在显示" : pet == "hidden" ? "后台待机" : "未启动", pet == "shown", false);
            petDetail.Text = pet=="shown" ? "可以从桌宠右键菜单进入对话。" : pet=="hidden" ? "显示服务待机，可以快速恢复桌宠。" : "打开桌宠会一并启动显示服务。";
            SetBadge(desktopState, desktop == "ready" ? "桥接已就绪" : desktop == "offline" ? "桥接未连接" : "未启用", desktop == "ready", desktop == "offline");
            statusUpdated.Text = "更新于 " + DateTime.Now.ToString("HH:mm:ss");
            statusUpdated.ForeColor = muted;
            if(!busy) { greet.Enabled = qq == "connected" && Value(data,"accountId").Length > 0 && warning.Length == 0; qqOn.Enabled = qq == "stopped"; qqOff.Enabled = qq != "stopped"; petOn.Enabled = pet != "shown"; petOff.Enabled = pet == "shown"; }
    }
    [STAThread]
    public static void Main(string[] args) {
        Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
        if (Array.IndexOf(args,"--self-test") >= 0) {
            using(ControlPanel form = new ControlPanel()) {
                string tmp = Path.Combine(form.root, "tmp");
                Directory.CreateDirectory(tmp);
                try { form.VerifyCardHeadings(); }
                catch (InvalidOperationException error) {
                    File.WriteAllText(Path.Combine(tmp, "panel-self-test.json"), new JavaScriptSerializer().Serialize(new { ok = false, error = error.Message }));
                    form.tray.Visible = false; form.tray.Dispose();
                    Environment.ExitCode = 1;
                    return;
                }
                bool logFiltersOk = form.logView.VerifyFilters(Path.Combine(tmp, "panel-test-" + Guid.NewGuid().ToString("N") + ".log"));
                bool ok = form.actions.Count == 8 && logFiltersOk;
                File.WriteAllText(Path.Combine(tmp,"panel-self-test.json"),"{\"ok\":"+(ok?"true":"false")+",\"actions\":"+form.actions.Count+",\"logFilters\":"+(logFiltersOk?"true":"false")+"}");
                if(File.Exists(Path.Combine(form.root,".tools","node","node.exe"))) {
                    form.ApplyStatus(form.Call("status"));
                }
                if (Array.IndexOf(args,"--capture") >= 0) {
                    form.Show(); Application.DoEvents(); form.PerformLayout();
                    form.SavePreview("panel-preview.png");
                    Size normal = form.Size;
                    form.Width = form.MinimumSize.Width;
                    form.PerformLayout();
                    form.SavePreview("panel-narrow-preview.png");
                    form.Size = normal;
                    form.SelectPage(true);
                    DateTime until = DateTime.UtcNow.AddMilliseconds(900);
                    while(DateTime.UtcNow < until) { Application.DoEvents(); Thread.Sleep(15); }
                    form.SavePreview("panel-logs-preview.png");
                    form.exiting = true; form.Close();
                }
                form.tray.Visible = false; form.tray.Dispose();
                Environment.ExitCode = ok ? 0 : 1;
            } return;
        }
        bool created;
        using(var show = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\DeepseekHarnessPanelShow"))
        using(var mutex = new Mutex(true, @"Local\DeepseekHarnessControlPanel", out created)) {
            if (!created) { show.Set(); return; }
            using (var form = new ControlPanel()) {
                RegisteredWaitHandle wake = ThreadPool.RegisterWaitForSingleObject(show, delegate {
                    if (form.IsHandleCreated && !form.IsDisposed) {
                        try { form.BeginInvoke(new Action(form.Restore)); } catch (InvalidOperationException) {}
                    }
                }, null, Timeout.Infinite, false);
                try { Application.Run(form); } finally { wake.Unregister(null); }
            }
        }
    }
    private void SavePreview(string filename) {
        using(var preview = new Bitmap(Width,Height)) {
            DrawToBitmap(preview,new Rectangle(0,0,Width,Height));
            preview.Save(Path.Combine(root,"tmp",filename),System.Drawing.Imaging.ImageFormat.Png);
        }
    }
}
