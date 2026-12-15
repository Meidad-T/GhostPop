using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace GhostPop
{
    /// <summary>The main GhostPop window: hosts the HTML UI (ui/*) in WebView2.</summary>
    sealed class MainWindow : Form
    {
        static readonly Color Background = Color.FromArgb(245, 245, 250);
        readonly WebView2 web;
        bool navigated;

        public event Action Rendered;
        public event Action<string> JsError;

        public MainWindow(Size? logicalSize = null)
        {
            Text = "GhostPop";
            Icon = AppIcon.Get(32);
            BackColor = Background;
            StartPosition = FormStartPosition.Manual;

            var screen = Screen.FromPoint(Cursor.Position);
            var wa = screen.WorkingArea;
            float scale = Native.DpiForScreen(screen) / 96f;
            var want = logicalSize ?? new Size(1240, 800);
            int w = Math.Min((int)(want.Width * scale), (int)(wa.Width * 0.95));
            int h = Math.Min((int)(want.Height * scale), (int)(wa.Height * 0.95));
            Bounds = new Rectangle(wa.Left + (wa.Width - w) / 2, wa.Top + (wa.Height - h) / 2, w, h);
            MinimumSize = new Size(Math.Min((int)(940 * scale), w), Math.Min((int)(620 * scale), h));

            web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Background };
            Controls.Add(web);
        }

        protected override async void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            await InitWebAsync();
        }

        async Task InitWebAsync()
        {
            try
            {
                Directory.CreateDirectory(Paths.WebViewData);
                var env = await CoreWebView2Environment.CreateAsync(null, Paths.WebViewData, null);
                await web.EnsureCoreWebView2Async(env);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                Log.Info("WebView2 runtime not found");
                BeginInvoke((Action)ShowRuntimeMissing);
                return;
            }
            catch (Exception ex)
            {
                Log.Error("WebView2 failed to start", ex);
                MessageBox.Show(this, "GhostPop couldn't open its window:\n\n" + ex.Message + "\n\nYour reminders still pop up in the background.",
                    "GhostPop", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                BeginInvoke((Action)Close);
                return;
            }

            var core = web.CoreWebView2;
            var s = core.Settings;
            s.AreDevToolsEnabled = Environment.GetEnvironmentVariable("GHOSTPOP_DEVTOOLS") == "1";
            s.IsStatusBarEnabled = false;
            s.IsZoomControlEnabled = false;
            s.AreBrowserAcceleratorKeysEnabled = false;
            s.IsGeneralAutofillEnabled = false;
            s.IsPasswordAutosaveEnabled = false;

            core.WebMessageReceived += OnWebMessage;
            core.NewWindowRequested += (o, a) => a.Handled = true;
            core.NavigationStarting += (o, a) =>
            {
                // The UI is a single page; block anything else (e.g. a file dropped on the window).
                if (navigated) a.Cancel = true;
                navigated = true;
            };
            core.ProcessFailed += (o, a) =>
            {
                Log.Info("WebView2 process failed: " + a.ProcessFailedKind);
                if (a.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited ||
                    a.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
                {
                    BeginInvoke((Action)(() => { navigated = false; try { web.CoreWebView2?.NavigateToString(UiBundle.Html); } catch { } }));
                }
            };
            core.NavigateToString(UiBundle.Html);
        }

        void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            Dictionary<string, object> msg;
            try
            {
                string raw = e.TryGetWebMessageAsString();
                msg = Store.Json().DeserializeObject(raw) as Dictionary<string, object>;
            }
            catch (Exception ex) { Log.Error("Bad message from UI", ex); return; }
            if (msg == null || !msg.TryGetValue("type", out var typeObj)) return;

            try
            {
                switch (typeObj as string)
                {
                    case "ready":
                        SendState();
                        break;
                    case "rendered":
                        Rendered?.Invoke();
                        break;
                    case "save":
                        if (msg.TryGetValue("state", out var st) && st != null)
                            Store.Replace(Store.Json().ConvertToType<AppData>(st));
                        break;
                    case "test":
                        if (msg.TryGetValue("reminder", out var rObj) && rObj is Dictionary<string, object> r)
                        {
                            string text = r.TryGetValue("message", out var m) ? m as string : null;
                            var style = r.TryGetValue("style", out var so) && so != null ? Store.Json().ConvertToType<PopStyle>(so) : new PopStyle();
                            PopupManager.Show(text, style, DateTime.Now, true);
                        }
                        break;
                    case "jsError":
                        string err = (msg.TryGetValue("message", out var em) ? em : "") + " (" + (msg.TryGetValue("source", out var src) ? src : "") + ":" + (msg.TryGetValue("line", out var ln) ? ln : "") + ")";
                        Log.Info("UI error: " + err);
                        JsError?.Invoke(err);
                        break;
                }
            }
            catch (Exception ex) { Log.Error("Handling UI message '" + typeObj + "' failed", ex); }
        }

        void SendState()
        {
            var payload = new Dictionary<string, object>
            {
                { "type", "state" },
                { "state", Store.Data },
                { "version", Program.Version },
            };
            web.CoreWebView2.PostWebMessageAsString(Store.Json().Serialize(payload));
        }

        void ShowRuntimeMissing()
        {
            var answer = MessageBox.Show(this,
                "GhostPop needs a free Microsoft component called \"WebView2\" to show this window.\n\n" +
                "Click OK to download it. Run the downloaded file, then open GhostPop again.\n\n" +
                "Your reminders keep popping up in the meantime.",
                "GhostPop", MessageBoxButtons.OKCancel, MessageBoxIcon.Information);
            if (answer == DialogResult.OK)
            {
                try { Process.Start("https://go.microsoft.com/fwlink/p/?LinkId=2124703"); } catch (Exception ex) { Log.Error("Opening download link", ex); }
            }
            Close();
        }

        // ----- used by the self-test
        public Task<string> RunScript(string js) => web.CoreWebView2.ExecuteScriptAsync(js);

        public async Task CapturePng(string path)
        {
            using (var fs = File.Create(path))
                await web.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, fs);
        }
    }

    static class UiBundle
    {
        static string html;

        /// <summary>index.html with app.css and app.js inlined (all embedded in the exe).</summary>
        public static string Html
        {
            get
            {
                if (html != null) return html;
                string page = Resources.Text("ui.index.html");
                page = page.Replace("<link rel=\"stylesheet\" href=\"app.css\">", "<style>\n" + Resources.Text("ui.app.css") + "\n</style>");
                page = page.Replace("<script src=\"app.js\"></script>", "<script>\n" + Resources.Text("ui.app.js") + "\n</script>");
                html = page;
                return html;
            }
        }
    }
}
