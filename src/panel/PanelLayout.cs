using System;
using System.Drawing;
using System.Windows.Forms;

internal sealed partial class ControlPanel
{
    private readonly Color muted = Color.FromArgb(92, 106, 128);
    private readonly Color warningColor = Color.FromArgb(149, 81, 19);
    private readonly Color surface = Color.FromArgb(242, 245, 251);
    private readonly Color sidebarColor = Color.FromArgb(24, 29, 48);
    private readonly Label qqDetail = new Label(), petDetail = new Label(), desktopState = new Label(), statusUpdated = new Label();
    private readonly Label qqTitle = new Label(), petTitle = new Label(), bridgeTitle = new Label();
    private Panel overview;
    private LogView logView;
    private Button overviewNav, logsNav;

    private void BuildInterface() {
        Text = "DeepSeek Harness 控制面板";
        ClientSize = new Size(1100, 682);
        MinimumSize = new Size(976, 690);
        AutoScaleMode = AutoScaleMode.Dpi;
        AutoScaleDimensions = new SizeF(96F, 96F);
        StartPosition = FormStartPosition.CenterScreen;
        Font = new Font("Microsoft YaHei UI", 10F);
        ForeColor = ink;
        BackColor = surface;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) ?? SystemIcons.Application;

        Panel body = new Panel { Dock = DockStyle.Fill };
        Panel sidebar = new Panel { Dock = DockStyle.Left, Width = 188, BackColor = sidebarColor };
        Controls.Add(body);
        Controls.Add(sidebar);
        var mark = new PictureBox { Image = Icon.ToBitmap(), SizeMode = PictureBoxSizeMode.Zoom };
        mark.SetBounds(22, 25, 38, 38); sidebar.Controls.Add(mark);
        LabelAt(sidebar, "DeepSeek", 69, 26, 108, 25).Font = new Font(Font.FontFamily, 13F, FontStyle.Bold);
        LabelAt(sidebar, "HARNESS", 70, 52, 100, 20).ForeColor = Color.FromArgb(184, 193, 220);
        sidebar.ForeColor = Color.White;

        overviewNav = Navigation(sidebar, "运行总览", 111, delegate { SelectPage(false); });
        logsNav = Navigation(sidebar, "日志中心", 159, delegate { SelectPage(true); });
        Navigation(sidebar, "打开项目目录", 226, delegate { OpenFolder(""); });
        Button exit = Navigation(sidebar, "退出面板", 0, delegate { exiting = true; Close(); });
        sidebar.Resize += delegate { exit.Top = sidebar.Height - exit.Height - 21; };

        overview = new Panel { Dock = DockStyle.Fill, Padding = new Padding(28, 25, 28, 20), AutoScroll = true };
        body.Controls.Add(overview);
        logView = new LogView(root, Font, ink, muted, surface) { Dock = DockStyle.Fill };
        body.Controls.Add(logView);
        BuildOverview();
        SelectPage(false);
    }

    private Button Navigation(Panel parent, string caption, int y, EventHandler click) {
        var button = PlainButton(parent, caption, 14, y);
        button.Width = 160; button.Height = 39;
        button.BackColor = sidebarColor; button.ForeColor = Color.FromArgb(225, 230, 247);
        button.FlatAppearance.BorderSize = 0;
        button.FlatAppearance.MouseOverBackColor = Color.FromArgb(55, 62, 90);
        button.TextAlign = ContentAlignment.MiddleLeft; button.Padding = new Padding(9, 0, 0, 0);
        button.Click += click;
        return button;
    }

    private void SelectPage(bool logs) {
        overview.Visible = !logs; logView.Visible = logs;
        if (logs) logView.BringToFront(); else overview.BringToFront();
        Color selected = Color.FromArgb(60, 51, 110);
        overviewNav.BackColor = logs ? sidebarColor : selected;
        logsNav.BackColor = logs ? selected : sidebarColor;
        if (logs) logView.Start(); else logView.Stop();
    }

    private void BuildOverview() {
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2, RowCount = 6, Margin = Padding.Empty };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50));
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50));
        foreach (int height in new[] { 96, 239, 100, 59, 75 })
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, height));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        overview.Controls.Add(layout);

        var header = new Panel { Dock = DockStyle.Fill, Margin = Padding.Empty };
        LabelAt(header, "运行总览", 0, 0, 250, 43).Font = new Font(Font.FontFamily, 24F, FontStyle.Bold);
        LabelAt(header, "管理 QQ 聊天、桌宠显示与 Desktop 桥接。", 1, 49, 490, 25).ForeColor = muted;
        statusUpdated.SetBounds(0, 10, 167, 27);
        statusUpdated.TextAlign = ContentAlignment.MiddleRight; statusUpdated.Text = "正在检查状态…"; statusUpdated.ForeColor = muted;
        header.Controls.Add(statusUpdated);
        header.Resize += delegate { statusUpdated.Left = header.ClientSize.Width - statusUpdated.Width - 1; };
        Span(layout, header, 0);

        Panel qq = ServiceCard("QQ", "QQ 聊天", qqTitle, qqState, qqDetail);
        Panel pet = ServiceCard("宠", "桌宠", petTitle, petState, petDetail);
        qq.Margin = new Padding(0, 0, 8, 16); pet.Margin = new Padding(8, 0, 0, 16);
        layout.Controls.Add(qq, 0, 1); layout.Controls.Add(pet, 1, 1);
        var qqActions = ActionRow(qq, 106);
        qqOn = FlowAction(qqActions, "启用 QQ", "qq-start");
        qqOff = FlowAction(qqActions, "停用 QQ", "qq-stop");
        FlowAction(qqActions, "扫码登录", "login");
        var qqTest = ActionRow(qq, 155);
        greet = FlowAction(qqTest, "测试打招呼", "greet");
        greet.Enabled = false;
        var petActions = ActionRow(pet, 106);
        petOn = FlowAction(petActions, "打开桌宠", "pet-start");
        petOff = FlowAction(petActions, "关闭桌宠", "pet-stop");

        Panel bridge = new Panel { Dock = DockStyle.Fill, BackColor = Color.White, Margin = new Padding(0, 0, 0, 16) };
        BuildCardHeading(bridge, null, "Desktop 桥接", bridgeTitle, desktopState, 10, 34, 13F);
        LabelAt(bridge, "将主人 QQ 私聊与桌宠对话接入同一段 Desktop 会话。", 20, 48, 580, 24).ForeColor = muted;
        Span(layout, bridge, 2);

        var general = new FlowLayoutPanel { Dock = DockStyle.Fill, Margin = Padding.Empty, WrapContents = false };
        Span(layout, general, 3);
        FlowAction(general, "全部启用", "all-start");
        FlowAction(general, "全部停用", "all-stop");
        Button bili = PlainButton(general, "B 站账号…", 0, 0);
        bili.Margin = new Padding(6, 0, 0, 0);
        bili.Click += async delegate {
            bili.Enabled = false;
            try { await ShowBiliAccount(); } finally { if (!bili.IsDisposed) bili.Enabled = true; }
        };

        var result = new Panel { Dock = DockStyle.Fill, BackColor = Color.FromArgb(231, 232, 249), Margin = Padding.Empty };
        LabelAt(result, "操作反馈", 15, 10, 86, 24).Font = new Font(Font.FontFamily, 10F, FontStyle.Bold);
        notice.SetBounds(16, 35, 700, 35);
        notice.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
        notice.Text = "等待操作。";
        notice.AutoEllipsis = true;
        result.Controls.Add(notice);
        result.Resize += delegate { notice.Width = Math.Max(0, result.Width - 32); };
        Span(layout, result, 4);
        var note = new Label { Dock = DockStyle.Fill, Text = "关闭窗口会收进托盘。退出面板后，后台服务继续运行。", ForeColor = muted, TextAlign = ContentAlignment.MiddleLeft, Margin = Padding.Empty };
        Span(layout, note, 5);

        foreach (Button button in new[] { qqOn, qqOff, petOn, petOff }) button.Enabled = false;
    }

    private static void Span(TableLayoutPanel layout, Control control, int row) {
        layout.Controls.Add(control, 0, row); layout.SetColumnSpan(control, 2);
    }

    private Panel ServiceCard(string symbol, string caption, Label title, Label badge, Label detail) {
        var card = new Panel { Dock = DockStyle.Fill, BackColor = Color.White };
        BuildCardHeading(card, symbol, caption, title, badge, 19, 37, 14F);
        detail.SetBounds(20, 73, 320, 24); detail.ForeColor = muted; detail.Text = "正在读取状态…";
        card.Controls.Add(detail);
        return card;
    }

    private void BuildCardHeading(Panel card, string symbol, string caption, Label title, Label badge, int top, int height, float titleSize) {
        var heading = new TableLayoutPanel {
            RowCount = 1,
            ColumnCount = symbol == null ? 2 : 3,
            AutoSize = true,
            AutoSizeMode = AutoSizeMode.GrowAndShrink,
            MinimumSize = new Size(0, height),
            Location = new Point(20, top),
            Margin = Padding.Empty,
            Padding = Padding.Empty
        };
        heading.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        for (int i = 0; i < heading.ColumnCount; i++)
            heading.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        int column = 0;
        if (symbol != null) {
            var tile = new Label {
                Text = symbol, Size = new Size(38, 36), Margin = new Padding(0, 0, 10, 0),
                Anchor = AnchorStyles.Left, TextAlign = ContentAlignment.MiddleCenter,
                ForeColor = pink, BackColor = Color.FromArgb(236, 232, 255),
                Font = new Font(Font.FontFamily, 11F, FontStyle.Bold)
            };
            heading.Controls.Add(tile, column++, 0);
        }
        title.Text = caption;
        title.AutoSize = true;
        title.Anchor = AnchorStyles.Left;
        title.Font = new Font(Font.FontFamily, titleSize, FontStyle.Bold);
        title.Margin = new Padding(0, 0, 14, 0);
        heading.Controls.Add(title, column++, 0);

        badge.AutoSize = true;
        badge.Anchor = AnchorStyles.Left;
        badge.Margin = Padding.Empty;
        badge.Padding = new Padding(8, 4, 8, 4);
        badge.TextAlign = ContentAlignment.MiddleCenter;
        SetBadge(badge, "检查中", false, false);
        heading.Controls.Add(badge, column, 0);
        card.Controls.Add(heading);
    }

    private void SetBadge(Label badge, string caption, bool active, bool warning) {
        badge.Text = caption;
        badge.ForeColor = active ? Color.FromArgb(18, 103, 71) : warning ? warningColor : muted;
        badge.BackColor = active ? Color.FromArgb(222, 245, 234) : warning ? Color.FromArgb(255, 240, 215) : surface;
    }

    private FlowLayoutPanel ActionRow(Panel card, int y) {
        var row = new FlowLayoutPanel { WrapContents = false, Margin = Padding.Empty };
        row.SetBounds(20, y, 339, 44);
        card.Controls.Add(row);
        return row;
    }

    private Button FlowAction(FlowLayoutPanel row, string label, string command) {
        Button button = ActionButton(row, label, 0, 0, command);
        button.Size = new Size(98, 38); button.Margin = new Padding(0, 0, 8, 0);
        return button;
    }

    private void VerifyCardHeadings() {
        Size normal = Size;
        try {
            foreach (int width in new[] { normal.Width, MinimumSize.Width }) {
                Width = width;
                PerformLayout();
                VerifyHeading(qqTitle, qqState, new[] { "已连接", "等待登录或重连", "账号异常", "正在启动", "已停用" });
                VerifyHeading(petTitle, petState, new[] { "正在显示", "后台待机", "未启动" });
                VerifyHeading(bridgeTitle, desktopState, new[] { "桥接已就绪", "桥接未连接", "未启用" });
            }
        } finally { Size = normal; }
    }

    private static void VerifyHeading(Label title, Label badge, string[] captions) {
        var heading = (TableLayoutPanel)badge.Parent;
        string original = badge.Text;
        try {
            foreach (string caption in captions) {
                badge.Text = caption;
                heading.PerformLayout();
                Size preferred = badge.GetPreferredSize(Size.Empty);
                if (title.Bounds.IntersectsWith(badge.Bounds) ||
                    !heading.ClientRectangle.Contains(badge.Bounds) ||
                    !heading.Parent.ClientRectangle.Contains(heading.Bounds) ||
                    badge.Width < preferred.Width || badge.Height < preferred.Height)
                    throw new InvalidOperationException("Clipped status badge: " + title.Text + " / " + caption +
                        " · title " + title.Bounds + " · badge " + badge.Bounds + " · preferred " + preferred +
                        " · heading " + heading.Bounds + " · card " + heading.Parent.ClientRectangle);
            }
        } finally { badge.Text = original; }
    }
}
