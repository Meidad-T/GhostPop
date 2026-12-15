using System;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace GhostPop
{
    /// <summary>
    /// The always-running part of GhostPop: tray icon + scheduler. The main window comes and goes;
    /// closing it does not stop reminders.
    /// </summary>
    sealed class AgentContext : ApplicationContext
    {
        readonly Control ui;
        readonly NotifyIcon tray;
        readonly Scheduler scheduler;
        readonly EventWaitHandle showEvent, quitEvent;
        MainWindow window;

        public AgentContext(bool showWindow, EventWaitHandle showEvent, EventWaitHandle quitEvent)
        {
            this.showEvent = showEvent;
            this.quitEvent = quitEvent;

            ui = new Control();
            ui.CreateControl();
            IntPtr handle = ui.Handle; // make sure BeginInvoke works from other threads
            GC.KeepAlive(handle);

            Store.Load();
            Startup.Ensure();

            var menu = new ContextMenuStrip();
            var open = menu.Items.Add("Open GhostPop", null, (s, e) => ShowWindow());
            open.Font = new Font(open.Font, FontStyle.Bold);
            menu.Items.Add("Show a test pop-up", null, (s, e) =>
                PopupManager.Show("This is a test pop-up. Looking good!", new PopStyle(), DateTime.Now, true));

            tray = new NotifyIcon
            {
                Icon = AppIcon.Get(SystemInformation.SmallIconSize.Width),
                Text = "GhostPop - your reminders are on",
                ContextMenuStrip = menu,
                Visible = true,
            };
            tray.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) ShowWindow(); };
            tray.BalloonTipClicked += (s, e) => ShowWindow();

            scheduler = new Scheduler();
            scheduler.Due += (r, at) => PopupManager.Show(r.message, r.style, at, false);
            scheduler.Start();

            new Thread(WaitForSignals) { IsBackground = true, Name = "GhostPop signals" }.Start();

            if (showWindow) ShowWindow();
        }

        void WaitForSignals()
        {
            var handles = new WaitHandle[] { showEvent, quitEvent };
            while (true)
            {
                int which = WaitHandle.WaitAny(handles);
                try
                {
                    if (which == 0) ui.BeginInvoke((Action)ShowWindow);
                    else { ui.BeginInvoke((Action)ExitThread); return; }
                }
                catch (Exception ex) { Log.Error("Signal handling", ex); }
            }
        }

        void ShowWindow()
        {
            try
            {
                if (window == null || window.IsDisposed)
                {
                    window = new MainWindow();
                    window.FormClosed += (s, e) => { window = null; OnWindowClosed(); };
                    window.Show();
                }
                else
                {
                    if (window.WindowState == FormWindowState.Minimized) window.WindowState = FormWindowState.Normal;
                    window.Show();
                }
                Native.ForceForeground(window);
            }
            catch (Exception ex) { Log.Error("Opening the window", ex); }
        }

        void OnWindowClosed()
        {
            var settings = Store.Data.settings;
            if (settings.trayTipShown) return;
            settings.trayTipShown = true;
            Store.Save();
            tray.ShowBalloonTip(10000, "GhostPop is still on",
                "Your reminders will still pop up with this window closed. To open GhostPop again, use its desktop or Start menu shortcut, or the ghost icon near the clock.",
                ToolTipIcon.Info);
        }

        protected override void ExitThreadCore()
        {
            Log.Info("GhostPop stopping");
            PopupManager.CloseAll();
            scheduler.Dispose();
            tray.Visible = false;
            tray.Dispose();
            if (window != null && !window.IsDisposed) window.Close();
            base.ExitThreadCore();
        }
    }

    /// <summary>Starts GhostPop (quietly) whenever the user signs in to Windows.</summary>
    static class Startup
    {
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

        public static void Ensure()
        {
            try
            {
                string want = "\"" + Application.ExecutablePath + "\" --background";
                using (var key = Registry.CurrentUser.CreateSubKey(RunKey))
                {
                    if (key != null && !string.Equals(key.GetValue("GhostPop") as string, want, StringComparison.OrdinalIgnoreCase))
                        key.SetValue("GhostPop", want);
                }
            }
            catch (Exception ex) { Log.Error("Registering for Windows startup", ex); }
        }
    }
}
