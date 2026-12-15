using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.Linq;
using System.Windows.Forms;

namespace GhostPop
{
    /// <summary>One reminder shown on one or more screens. Clicking "OK, got it" on any screen closes all of them.</summary>
    sealed class PopupGroup
    {
        public readonly List<PopupForm> Forms = new List<PopupForm>();
        public Timer AutoClose;
        public bool Closed { get; private set; }
        public string Message;

        public void Dismiss()
        {
            if (Closed) return;
            Closed = true;
            AutoClose?.Stop();
            AutoClose?.Dispose();
            foreach (var f in Forms.ToArray()) f.CloseNow();
            PopupManager.Forget(this);
        }
    }

    static class PopupManager
    {
        static readonly List<PopupGroup> Open = new List<PopupGroup>();
        static Timer keepOnTop;

        public static IReadOnlyList<PopupGroup> OpenGroups => Open;

        public static PopupGroup Show(string message, PopStyle style, DateTime when, bool isTest)
        {
            var settings = Store.Data.settings;
            int minutes = Math.Max(1, settings.autoCloseMinutes);
            var closeAt = DateTime.Now.AddMinutes(minutes);
            var screens = settings.allScreens ? Screen.AllScreens : new[] { Screen.PrimaryScreen };
            style = Store.NormalizeStyle(new PopStyle { bg = style?.bg, fg = style?.fg, size = style?.size });
            if (string.IsNullOrWhiteSpace(message)) message = "Reminder";

            var group = new PopupGroup { Message = message };
            int stack = Open.Count;
            for (int i = 0; i < screens.Length; i++)
                group.Forms.Add(new PopupForm(group, screens[i], message, style, when, closeAt, isTest, stack, i == 0));
            Open.Add(group);

            foreach (var f in group.Forms) f.Show();
            foreach (var f in group.Forms) Native.MakeTopmost(f.Handle);
            if (group.Forms.Count > 0)
            {
                Native.ForceForeground(group.Forms[0]);
                Native.Flash(group.Forms[0]);
            }
            if (settings.sound) Chime.Play();

            group.AutoClose = new Timer { Interval = minutes * 60 * 1000 };
            group.AutoClose.Tick += (s, e) => group.Dismiss();
            group.AutoClose.Start();

            if (keepOnTop == null)
            {
                // Re-assert "always on top" so apps that also use always-on-top can't cover the reminder.
                keepOnTop = new Timer { Interval = 1000 };
                keepOnTop.Tick += (s, e) =>
                {
                    foreach (var g in Open.ToArray())
                        foreach (var f in g.Forms)
                            if (!f.IsDisposed && f.IsHandleCreated) Native.MakeTopmost(f.Handle);
                };
            }
            keepOnTop.Start();
            Log.Info((isTest ? "Test pop-up: " : "Pop-up: ") + message);
            return group;
        }

        public static void Forget(PopupGroup g)
        {
            Open.Remove(g);
            if (Open.Count == 0) keepOnTop?.Stop();
        }

        public static void CloseAll()
        {
            foreach (var g in Open.ToArray()) g.Dismiss();
        }
    }

    /// <summary>The reminder window. Drawn by hand so it matches the preview in the app exactly.</summary>
    sealed class PopupForm : Form
    {
        // Logical (100% scale) sizes; must match SIZES in ui/app.js.
        static readonly Dictionary<string, (int width, float font)> SizeSpecs = new Dictionary<string, (int width, float font)>
        {
            { "s", (560, 30f) }, { "m", (640, 40f) }, { "l", (720, 54f) }, { "xl", (860, 72f) },
        };
        const TextFormatFlags MessageFlags = TextFormatFlags.HorizontalCenter | TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix | TextFormatFlags.TextBoxControl;
        const TextFormatFlags LineFlags = TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding;

        readonly PopupGroup group;
        readonly Screen screen;
        readonly string message;
        readonly PopStyle style;
        readonly DateTime when, closeAt;
        readonly bool isTest;
        readonly int stackIndex;
        readonly Color bg, fg, fgSoft, fgFaint, btnHover;
        readonly DateTime shownAt = DateTime.Now;

        float scale = 1f;
        Font headFont, headBold, msgFont, btnFont, footFont, pillFont;
        Rectangle headRect, msgRect, btnRect, footRect;
        bool hover, pressed, allowClose, closing;

        public PopupForm(PopupGroup group, Screen screen, string message, PopStyle style, DateTime when, DateTime closeAt, bool isTest, int stackIndex, bool showInTaskbar)
        {
            this.group = group;
            this.screen = screen;
            this.message = message.Replace("\r\n", "\n").Replace("\n", Environment.NewLine);
            this.style = style;
            this.when = when;
            this.closeAt = closeAt;
            this.isTest = isTest;
            this.stackIndex = stackIndex;

            bg = ColorTranslator.FromHtml(style.bg);
            fg = ColorTranslator.FromHtml(style.fg);
            fgSoft = Blend(fg, bg, 0.80);
            fgFaint = Blend(fg, bg, 0.66);
            btnHover = Blend(fg, bg, 0.86);

            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = showInTaskbar;
            TopMost = true;
            KeyPreview = true;
            MaximizeBox = false;
            MinimizeBox = false;
            ControlBox = false;
            Text = isTest ? "GhostPop (test)" : "GhostPop reminder: " + message;
            Icon = AppIcon.Get(32);
            BackColor = bg;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);

            scale = Native.DpiForScreen(screen) / 96f;
            ComputeLayout();
        }

        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                cp.ClassStyle |= 0x00020000; // CS_DROPSHADOW
                cp.ExStyle |= 0x00000008;    // WS_EX_TOPMOST
                return cp;
            }
        }

        protected override bool ShowWithoutActivation => false;

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            Native.RoundCorners(Handle);
        }

        int S(float v) => (int)Math.Round(v * scale);

        void ComputeLayout()
        {
            var spec = SizeSpecs.TryGetValue(style.size ?? "l", out var sp) ? sp : SizeSpecs["l"];
            var wa = screen.WorkingArea;
            int width = Math.Min(S(spec.width), (int)(wa.Width * 0.92));
            int padX = S(36), padTop = S(30), padBottom = S(26);
            int innerW = width - 2 * padX;

            DisposeFonts();
            headFont = new Font("Segoe UI", 15f * scale, FontStyle.Regular, GraphicsUnit.Pixel);
            headBold = new Font("Segoe UI Semibold", 15f * scale, FontStyle.Regular, GraphicsUnit.Pixel);
            pillFont = new Font("Segoe UI Semibold", 12f * scale, FontStyle.Regular, GraphicsUnit.Pixel);
            btnFont = new Font("Segoe UI Semibold", 19f * scale, FontStyle.Regular, GraphicsUnit.Pixel);
            footFont = new Font("Segoe UI", 13f * scale, FontStyle.Regular, GraphicsUnit.Pixel);

            // Shrink very long messages until they fit on the screen.
            float fontPx = spec.font * scale;
            int maxMsgH = (int)(wa.Height * 0.6);
            Size msgSize;
            while (true)
            {
                msgFont?.Dispose();
                msgFont = new Font("Segoe UI Semibold", fontPx, FontStyle.Regular, GraphicsUnit.Pixel);
                msgSize = TextRenderer.MeasureText(message, msgFont, new Size(innerW, int.MaxValue), MessageFlags);
                if (msgSize.Height <= maxMsgH || fontPx <= 14f * scale) break;
                fontPx *= 0.9f;
            }

            int headH = S(24), gap1 = S(22), gap2 = S(28), btnH = S(58), gap3 = S(12), footH = S(18);
            headRect = new Rectangle(padX, padTop, innerW, headH);
            msgRect = new Rectangle(padX, headRect.Bottom + gap1, innerW, Math.Min(msgSize.Height, maxMsgH));
            btnRect = new Rectangle(padX, msgRect.Bottom + gap2, innerW, btnH);
            footRect = new Rectangle(padX, btnRect.Bottom + gap3, innerW, footH);
            int height = footRect.Bottom + padBottom;

            int offset = S(36) * (stackIndex % 6);
            int x = wa.Left + (wa.Width - width) / 2 + offset;
            int y = wa.Top + (int)((wa.Height - height) * 0.42) + offset;
            Bounds = new Rectangle(x, y, width, height);
        }

        protected override void WndProc(ref Message m)
        {
            const int WM_DPICHANGED = 0x02E0;
            if (m.Msg == WM_DPICHANGED)
            {
                int dpi = (int)((long)m.WParam & 0xFFFF);
                if (dpi >= 72) { scale = dpi / 96f; ComputeLayout(); Invalidate(); }
                m.Result = IntPtr.Zero;
                return;
            }
            base.WndProc(ref m);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.Clear(bg);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;

            // Header: ghost icon, "GhostPop · 4:00 PM", and a TEST badge for previews.
            int icon = S(22);
            g.DrawImage(AppIcon.Image(icon), new Rectangle(headRect.X, headRect.Y + (headRect.Height - icon) / 2, icon, icon));
            int x = headRect.X + icon + S(8);
            const string brand = "GhostPop";
            var brandSize = TextRenderer.MeasureText(g, brand, headBold, Size.Empty, LineFlags);
            TextRenderer.DrawText(g, brand, headBold, new Rectangle(x, headRect.Y, brandSize.Width + 2, headRect.Height), fgSoft, LineFlags);
            x += brandSize.Width + S(8);
            string time = "·   " + when.ToString("t", CultureInfo.CurrentCulture);
            TextRenderer.DrawText(g, time, headFont, new Rectangle(x, headRect.Y, headRect.Right - x, headRect.Height), fgSoft, LineFlags);
            if (isTest)
            {
                var ps = TextRenderer.MeasureText(g, "TEST", pillFont, Size.Empty, LineFlags);
                var pill = new Rectangle(headRect.Right - ps.Width - S(20), headRect.Y + S(2), ps.Width + S(20), headRect.Height - S(4));
                using (var path = RoundRect(pill, pill.Height / 2f))
                using (var pen = new Pen(fgSoft, Math.Max(1f, 1.5f * scale)))
                    g.DrawPath(pen, path);
                TextRenderer.DrawText(g, "TEST", pillFont, pill, fgSoft, LineFlags | TextFormatFlags.HorizontalCenter);
            }

            // Message
            TextRenderer.DrawText(g, message, msgFont, msgRect, fg, MessageFlags | TextFormatFlags.EndEllipsis);

            // Button (inverted colors)
            using (var path = RoundRect(btnRect, btnRect.Height / 2f))
            using (var brush = new SolidBrush(hover ? btnHover : fg))
                g.FillPath(brush, path);
            TextRenderer.DrawText(g, "OK, got it", btnFont, btnRect, bg, LineFlags | TextFormatFlags.HorizontalCenter);

            // Footer
            string foot = "Closes on its own at " + closeAt.ToString("t", CultureInfo.CurrentCulture);
            TextRenderer.DrawText(g, foot, footFont, footRect, fgFaint, LineFlags | TextFormatFlags.HorizontalCenter);
        }

        // ----- interaction: only a mouse click on the button closes the pop-up
        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            bool h = btnRect.Contains(e.Location);
            if (h != hover)
            {
                hover = h;
                Cursor = h ? Cursors.Hand : Cursors.Default;
                Invalidate(btnRect);
            }
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            if (hover) { hover = false; Cursor = Cursors.Default; Invalidate(btnRect); }
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            // Ignore clicks in the first moment so a click that was already happening doesn't dismiss it unseen.
            pressed = e.Button == MouseButtons.Left && btnRect.Contains(e.Location) && (DateTime.Now - shownAt).TotalMilliseconds > 600;
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (pressed && e.Button == MouseButtons.Left && btnRect.Contains(e.Location)) group.Dismiss();
            pressed = false;
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData) => true;  // swallow keyboard (Enter/Space/Esc)
        protected override bool ProcessDialogKey(Keys keyData) => true;

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            // Block Alt+F4 and similar; still allow Windows shutdown / Task Manager.
            if (!allowClose && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; return; }
            base.OnFormClosing(e);
            if (!e.Cancel) closing = true;
        }

        protected override void OnFormClosed(FormClosedEventArgs e)
        {
            closing = true;
            base.OnFormClosed(e);
            if (!group.Closed) group.Dismiss();
        }

        public void CloseNow()
        {
            allowClose = true;
            if (!closing && !IsDisposed) Close();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) DisposeFonts();
            base.Dispose(disposing);
        }

        void DisposeFonts()
        {
            headFont?.Dispose(); headBold?.Dispose(); msgFont?.Dispose(); btnFont?.Dispose(); footFont?.Dispose(); pillFont?.Dispose();
            headFont = headBold = msgFont = btnFont = footFont = pillFont = null;
        }

        static GraphicsPath RoundRect(Rectangle r, float radius)
        {
            float d = Math.Min(radius * 2, Math.Min(r.Width, r.Height));
            var p = new GraphicsPath();
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        static Color Blend(Color a, Color b, double amountOfA)
        {
            return Color.FromArgb(
                (int)Math.Round(a.R * amountOfA + b.R * (1 - amountOfA)),
                (int)Math.Round(a.G * amountOfA + b.G * (1 - amountOfA)),
                (int)Math.Round(a.B * amountOfA + b.B * (1 - amountOfA)));
        }
    }
}
