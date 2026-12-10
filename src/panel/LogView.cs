using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class LogView : UserControl
{
    private sealed class Source {
        public readonly string Title, Path;
        public readonly bool ErrorStream;
        public Source(string title, string path, bool errorStream = false) { Title = title; Path = path; ErrorStream = errorStream; }
        public override string ToString() { return Title; }
    }
    private sealed class Entry {
        public string Time, Level, Body, Raw;
    }
    private static readonly string[] Keys = { "panel", "qq", "napcat", "pet", "qq-login" };
    private static readonly Regex Ansi = new Regex(@"\x1b\[[0-?]*[ -/]*[@-~]", RegexOptions.Compiled);
    private static readonly Regex Timestamp = new Regex(@"^\[?(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)\]?\s*", RegexOptions.Compiled);
    private static readonly Regex Severity = new Regex(@"^[\[\s]*(ERROR|ERR|WARN|WARNING|INFO|DEBUG|TRACE|FATAL)(?=\W|$)[\]\s:]*", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private readonly string root;
    private readonly Color muted;
    private readonly ComboBox service = new ComboBox(), files = new ComboBox(), level = new ComboBox();
    private readonly TextBox search = new TextBox();
    private readonly CheckBox follow = new CheckBox { Text = "实时跟随", AutoSize = true, Checked = true };
    private readonly Label count = new Label(), privacy = new Label();
    private readonly DataGridView grid = new DataGridView();
    private readonly Timer timer = new Timer { Interval = 3000 };
    private List<Entry> entries = new List<Entry>();
    private string signature, loadedVersion;
    private bool updatingFiles, loading, active;
    private int requestVersion;
    private const int ReadLimit = 640 * 1024, LineLimit = 3500;

    public LogView(string root, Font font, Color ink, Color muted, Color background) {
        this.root = root; this.muted = muted;
        Font = font; ForeColor = ink; BackColor = background;
        Padding = new Padding(28, 25, 28, 18);
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, RowCount = 6, ColumnCount = 1 };
        foreach (int height in new[] { 81, 64, 49 }) layout.RowStyles.Add(new RowStyle(SizeType.Absolute, height));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 28));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 25));
        Controls.Add(layout);

        var header = new Panel { Dock = DockStyle.Fill, Margin = Padding.Empty };
        var title = new Label { Text = "日志中心", Font = new Font(font.FontFamily, 24F, FontStyle.Bold), AutoSize = true };
        title.Location = new Point(0, 0); header.Controls.Add(title);
        var intro = new Label { Text = "按服务选择日志，筛选级别或搜索关键词。", ForeColor = muted, AutoSize = true, Location = new Point(2, 49) };
        header.Controls.Add(intro);
        layout.Controls.Add(header, 0, 0);

        var filters = Row();
        service.Items.AddRange(new object[] { "控制面板", "QQ 桥接", "NapCat", "桌宠", "QQ 扫码登录" });
        level.Items.AddRange(new object[] { "全部级别", "ERROR", "WARN", "INFO", "DEBUG" });
        AddField(filters, "服务", service, 118);
        AddField(filters, "日志文件", files, 218);
        AddField(filters, "级别", level, 104);
        AddField(filters, "关键词", search, 198);
        layout.Controls.Add(filters, 0, 1);
        var toolbar = Row();
        ToolButton(toolbar, "刷新", 66, async delegate { await Reload(true); });
        ToolButton(toolbar, "复制选中行", 102, delegate { CopyRows(); });
        ToolButton(toolbar, "日志目录", 88, delegate { OpenLogFolder(); });
        follow.Margin = new Padding(16, 8, 0, 0);
        toolbar.Controls.Add(follow);
        layout.Controls.Add(toolbar, 0, 2);

        grid.Dock = DockStyle.Fill; grid.Margin = Padding.Empty; grid.BackgroundColor = Color.White;
        grid.BorderStyle = BorderStyle.FixedSingle; grid.GridColor = Color.FromArgb(228, 233, 243);
        grid.ReadOnly = true; grid.AllowUserToAddRows = false; grid.AllowUserToDeleteRows = false;
        grid.AllowUserToResizeRows = false; grid.RowHeadersVisible = false; grid.MultiSelect = true;
        grid.SelectionMode = DataGridViewSelectionMode.FullRowSelect;
        grid.EnableHeadersVisualStyles = false;
        grid.ColumnHeadersDefaultCellStyle.BackColor = Color.FromArgb(229, 235, 248);
        grid.ColumnHeadersDefaultCellStyle.ForeColor = ink;
        grid.ColumnHeadersHeight = 34;
        grid.DefaultCellStyle.Font = new Font("Cascadia Mono", 9F);
        grid.RowTemplate.Height = grid.DefaultCellStyle.Font.Height + 10;
        grid.DefaultCellStyle.ForeColor = ink;
        grid.DefaultCellStyle.SelectionBackColor = Color.FromArgb(223, 226, 249);
        grid.DefaultCellStyle.SelectionForeColor = ink;
        grid.AlternatingRowsDefaultCellStyle.BackColor = Color.FromArgb(248, 250, 255);
        grid.Columns.Add(new DataGridViewTextBoxColumn {
            HeaderText = "本地时间",
            Width = TextRenderer.MeasureText("11-30 23:59:59", grid.DefaultCellStyle.Font).Width + 20,
            SortMode = DataGridViewColumnSortMode.NotSortable
        });
        grid.Columns.Add(new DataGridViewTextBoxColumn {
            HeaderText = "级别",
            Width = TextRenderer.MeasureText("ERROR", grid.DefaultCellStyle.Font).Width + 22,
            SortMode = DataGridViewColumnSortMode.NotSortable
        });
        grid.Columns.Add(new DataGridViewTextBoxColumn { HeaderText = "事件", AutoSizeMode = DataGridViewAutoSizeColumnMode.Fill, SortMode = DataGridViewColumnSortMode.NotSortable });
        grid.CellDoubleClick += delegate(object sender, DataGridViewCellEventArgs e) { if (e.RowIndex >= 0) ShowEntry((Entry)grid.Rows[e.RowIndex].Tag); };
        layout.Controls.Add(grid, 0, 3);

        count.Dock = DockStyle.Fill; count.ForeColor = muted; count.TextAlign = ContentAlignment.BottomLeft;
        privacy.Dock = DockStyle.Fill; privacy.ForeColor = muted; privacy.TextAlign = ContentAlignment.MiddleLeft;
        privacy.Text = "原始日志可能含账号或会话信息。对外分享前请检查。";
        layout.Controls.Add(count, 0, 4); layout.Controls.Add(privacy, 0, 5);

        service.SelectedIndex = 0; level.SelectedIndex = 0; RefreshSources();
        service.SelectedIndexChanged += async delegate { signature = null; await Reload(true); };
        files.SelectedIndexChanged += async delegate { if (!updatingFiles) await Reload(true); };
        search.TextChanged += delegate { ApplyFilter(false); };
        level.SelectedIndexChanged += delegate { ApplyFilter(false); };
        follow.CheckedChanged += async delegate { if (follow.Checked && active) await Reload(true); };
        timer.Tick += async delegate { if (follow.Checked) await Reload(false); };
    }

    public async void Start() { active = true; timer.Start(); await Reload(true); }
    public void Stop() { active = false; timer.Stop(); requestVersion++; }
    protected override void Dispose(bool disposing) { if (disposing) timer.Dispose(); base.Dispose(disposing); }

    private static FlowLayoutPanel Row() {
        return new FlowLayoutPanel { Dock = DockStyle.Fill, Margin = Padding.Empty, WrapContents = false };
    }
    private static void AddField(FlowLayoutPanel row, string title, Control field, int width) {
        var group = new Panel { Size = new Size(width, 54), Margin = new Padding(0, 0, 11, 0) };
        group.Controls.Add(new Label { Text = title, AutoSize = true, Location = new Point(0, 0) });
        field.SetBounds(0, 24, width, 28);
        field.AccessibleName = title;
        var combo = field as ComboBox;
        if (combo != null) {
            combo.DropDownStyle = ComboBoxStyle.DropDownList;
            combo.DrawMode = DrawMode.OwnerDrawFixed;
            combo.DrawItem += delegate(object sender, DrawItemEventArgs e) {
                e.DrawBackground();
                if (e.Index >= 0) {
                    Rectangle box = Rectangle.Inflate(e.Bounds, -3, 0);
                    TextRenderer.DrawText(e.Graphics, combo.GetItemText(combo.Items[e.Index]), combo.Font, box,
                        e.ForeColor, TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
                }
                e.DrawFocusRectangle();
            };
        }
        group.Controls.Add(field); row.Controls.Add(group);
    }
    private void ToolButton(FlowLayoutPanel row, string caption, int width, EventHandler action) {
        var button = new Button { Text = caption, Size = new Size(width, 34), Margin = new Padding(0, 0, 8, 0), BackColor = Color.White, FlatStyle = FlatStyle.Flat };
        button.FlatAppearance.BorderColor = Color.FromArgb(211, 218, 232);
        button.Click += action;
        row.Controls.Add(button);
    }

    private void RefreshSources() {
        string key = Keys[service.SelectedIndex];
        string folder = System.IO.Path.Combine(root, "data", "logs", key);
        var result = new List<Source>();
        string[] names = key == "panel" ? new[] { "events" } : new[] { "output", "error" };
        foreach (string name in names) result.Add(new Source(name + ".log · 当前", System.IO.Path.Combine(folder, name + ".log"), name == "error"));
        if (Directory.Exists(folder)) {
            foreach (string name in names)
                foreach (string path in Directory.GetFiles(folder, name + ".*.log").OrderByDescending(x => x, StringComparer.Ordinal).Take(5))
                    result.Add(new Source(System.IO.Path.GetFileName(path), path, name == "error"));
        }
        foreach (string legacy in key == "pet" ? new[] { "pet", "pet-host" } : new[] { key }) {
            foreach (string stream in new[] { "stdout", "stderr" }) {
                string path = System.IO.Path.Combine(root, "tmp", legacy + "." + stream + ".log");
                if (File.Exists(path)) result.Add(new Source(legacy + "." + stream + " · 旧版", path, stream == "stderr"));
            }
        }
        string current = String.Join("|", result.Select(item => item.Path));
        if (current == signature) return;
        signature = current;
        var prior = files.SelectedItem as Source;
        Source preferred = result.Find(item => prior != null && item.Path == prior.Path)
            ?? result.Find(item => File.Exists(item.Path) && new FileInfo(item.Path).Length > 0) ?? result[0];
        updatingFiles = true;
        try {
            files.Items.Clear(); files.Items.AddRange(result.ToArray());
            files.SelectedItem = preferred;
        } finally { updatingFiles = false; }
    }

    private async Task Reload(bool force) {
        if (!active || !force && loading) return;
        int version = ++requestVersion;
        loading = true;
        try {
            RefreshSources();
            var selected = files.SelectedItem as Source;
            if (selected == null) return;
            var info = new FileInfo(selected.Path);
            string key = selected.Path + (info.Exists ? "|" + info.LastWriteTimeUtc.Ticks + "|" + info.Length : "|missing");
            if (!force && loadedVersion == key) return;
            List<Entry> next = await Task.Run(() => ReadTail(selected));
            if (IsDisposed || version != requestVersion) return;
            entries = next; loadedVersion = key; ApplyFilter(follow.Checked);
        } catch (Exception error) {
            if (!IsDisposed && version == requestVersion) {
                entries.Clear(); grid.Rows.Clear();
                count.Text = "无法读取日志：" + error.Message;
            }
        } finally { if (version == requestVersion) loading = false; }
    }

    private static List<Entry> ReadTail(Source source) {
        var parsed = new List<Entry>();
        try {
            using (var file = new FileStream(source.Path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) {
                long start = Math.Max(0L, file.Length - ReadLimit);
                file.Seek(start, SeekOrigin.Begin);
                byte[] bytes = new byte[ReadLimit];
                int read = 0, chunk;
                while (read < bytes.Length && (chunk = file.Read(bytes, read, bytes.Length - read)) > 0) read += chunk;
                int offset = start > 0 ? Array.IndexOf(bytes, (byte)'\n', 0, read) + 1 : 0;
                if (start > 0 && offset == 0) return parsed;
                string[] lines = Encoding.UTF8.GetString(bytes, offset, read - offset).Split('\n');
                foreach (string line in lines.Skip(Math.Max(0, lines.Length - LineLimit))) {
                    string clean = Ansi.Replace(line.TrimEnd('\r'), "").TrimStart('\ufeff');
                    if (String.IsNullOrWhiteSpace(clean)) continue;
                    string content = clean, time = "", severity = source.ErrorStream ? "ERROR" : "INFO";
                    Match timestamp = Timestamp.Match(content);
                    DateTimeOffset value;
                    if (timestamp.Success && DateTimeOffset.TryParse(timestamp.Groups[1].Value, CultureInfo.InvariantCulture, DateTimeStyles.AssumeLocal, out value)) {
                        time = value.LocalDateTime.ToString("MM-dd HH:mm:ss");
                        content = content.Substring(timestamp.Length);
                    }
                    Match tag = Severity.Match(content);
                    if (tag.Success) {
                        severity = tag.Groups[1].Value.ToUpperInvariant();
                        if (severity == "ERR" || severity == "FATAL") severity = "ERROR";
                        if (severity == "WARNING") severity = "WARN";
                        if (severity == "TRACE") severity = "DEBUG";
                        content = content.Substring(tag.Length);
                    }
                    parsed.Add(new Entry { Time = time, Level = severity, Body = content, Raw = clean });
                }
            }
        } catch (FileNotFoundException) {} catch (DirectoryNotFoundException) {}
        return parsed;
    }

    private void ApplyFilter(bool scrollToEnd) {
        string query = search.Text.Trim();
        string severity = level.SelectedIndex <= 0 ? "" : (string)level.SelectedItem;
        grid.SuspendLayout();
        try {
            grid.Rows.Clear();
            foreach (Entry entry in entries) {
                if (severity.Length > 0 && entry.Level != severity || query.Length > 0 && entry.Raw.IndexOf(query, StringComparison.OrdinalIgnoreCase) < 0) continue;
                var row = grid.Rows[grid.Rows.Add(entry.Time, entry.Level, entry.Body)];
                row.Tag = entry;
                row.Cells[1].Style.ForeColor = entry.Level == "ERROR" ? Color.Maroon : entry.Level == "WARN" ? Color.SaddleBrown : muted;
            }
            grid.ClearSelection();
            if (scrollToEnd && grid.RowCount > 0) grid.FirstDisplayedScrollingRowIndex = grid.RowCount - 1;
        } finally { grid.ResumeLayout(); }
        count.Text = entries.Count == 0 ? "此文件暂无日志。" :
            "显示 " + grid.RowCount + " / " + entries.Count + " 行  ·  最近最多 3,500 行或 640 KiB  ·  双击查看完整事件";
    }
    private void ShowEntry(Entry entry) {
        using (var dialog = new Form { Text = "日志事件", StartPosition = FormStartPosition.CenterParent, ClientSize = new Size(660, 250), Font = Font }) {
            var text = new TextBox { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, Dock = DockStyle.Fill, Text = entry.Raw };
            dialog.Controls.Add(text); dialog.ShowDialog(this);
        }
    }
    private void CopyRows() {
        string text = String.Join(Environment.NewLine, grid.SelectedRows.Cast<DataGridViewRow>().OrderBy(row => row.Index).Select(row => ((Entry)row.Tag).Raw));
        if (text.Length == 0) return;
        try { Clipboard.SetText(text); count.Text = "已复制选中的日志行。"; }
        catch (System.Runtime.InteropServices.ExternalException) { count.Text = "剪贴板当前不可用，请稍后重试。"; }
    }
    private void OpenLogFolder() {
        var source = files.SelectedItem as Source;
        if (source == null) return;
        try {
            string folder = System.IO.Path.GetDirectoryName(source.Path);
            Directory.CreateDirectory(folder);
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(folder) { UseShellExecute = true });
        } catch (Exception error) { count.Text = "无法打开日志目录：" + error.Message; }
    }

    internal bool VerifyFilters(string sample) {
        try {
            File.WriteAllText(sample, "2026-11-30T08:00:00Z [INFO] connected\n2026-11-30T08:00:01Z [WARN] retrying\n2026-11-30T08:00:02Z [ERROR] retry failed\n");
            entries = ReadTail(new Source("fixture", sample));
            ApplyFilter(false);
            if (grid.RowCount != 3 || String.IsNullOrEmpty(entries[0].Time)) return false;
            search.Text = "retry";
            if (grid.RowCount != 2) return false;
            level.SelectedItem = "ERROR";
            return grid.RowCount == 1 && ((Entry)grid.Rows[0].Tag).Body == "retry failed";
        } finally {
            File.Delete(sample);
            entries.Clear();
            search.Clear();
            level.SelectedIndex = 0;
        }
    }
}
