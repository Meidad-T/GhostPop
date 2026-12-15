using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace GhostPop
{
    /// <summary>
    /// Automated end-to-end check run by the GitHub build on a real Windows machine:
    /// loads the UI, takes screenshots, shows pop-ups and waits for a scheduled reminder to fire.
    /// </summary>
    static class SelfTest
    {
        static readonly StringBuilder Report = new StringBuilder();
        static readonly object Gate = new object();
        static bool ok = true;
        static bool finished;
        static System.Threading.Timer watchdog;

        static void Line(string s) { lock (Gate) Report.AppendLine(DateTime.Now.ToString("HH:mm:ss.fff") + "  " + s); }
        static void Check(bool condition, string what) { Line((condition ? "ok    " : "FAIL  ") + what); if (!condition) ok = false; }

        public static int Run(string outDir)
        {
            outDir = Path.GetFullPath(outDir);
            Directory.CreateDirectory(outDir);
            watchdog = new System.Threading.Timer(_ => { Check(false, "self-test took too long"); Finish(outDir); Environment.Exit(3); },
                null, TimeSpan.FromMinutes(7), System.Threading.Timeout.InfiniteTimeSpan);

            Line("GhostPop " + Program.Version + " self-test on " + Environment.OSVersion + ", .NET " + Environment.Version);
            Line("Screens: " + string.Join(", ", Screen.AllScreens.Select(s => s.Bounds.Width + "x" + s.Bounds.Height + " @" + Native.DpiForScreen(s) + "dpi")));
            try
            {
                Store.Load();
                Check(Store.Data.reminders.Count > 0, "loaded " + Paths.DataFile + " (" + Store.Data.reminders.Count + " reminders, " + Store.Data.templates.Count + " templates)");
                LogicChecks();
                RoundTripChecks();
            }
            catch (Exception ex) { Check(false, "setup crashed: " + ex); }

            var win = new MainWindow(new Size(1280, 820));
            var jsErrors = new List<string>();
            var rendered = new TaskCompletionSource<bool>();
            win.JsError += m => jsErrors.Add(m);
            win.Rendered += () => rendered.TrySetResult(true);
            win.Shown += async (s, e) => await Sequence(win, rendered.Task, jsErrors, outDir);
            Application.Run(win);
            Finish(outDir);
            return ok ? 0 : 1;
        }

        static void LogicChecks()
        {
            var monday = new Reminder { time = "16:00", repeat = "weekly", date = "2026-12-01", days = new List<int> { 1 } };
            Check(Scheduler.OccursOn(monday, new DateTime(2026, 12, 14)), "weekly reminder happens on its weekday");
            Check(!Scheduler.OccursOn(monday, new DateTime(2026, 12, 15)), "weekly reminder skips other weekdays");
            Check(!Scheduler.OccursOn(monday, new DateTime(2026, 11, 30)), "weekly reminder doesn't start before its start date");
            var hits = Scheduler.OccurrencesBetween(monday, new DateTime(2026, 12, 14, 15, 59, 59, 500), new DateTime(2026, 12, 14, 16, 0, 0, 400)).ToList();
            Check(hits.Count == 1 && hits[0] == new DateTime(2026, 12, 14, 16, 0, 0), "fires exactly at 16:00:00");
            Check(!Scheduler.OccurrencesBetween(monday, new DateTime(2026, 12, 14, 16, 0, 0, 400), new DateTime(2026, 12, 14, 16, 0, 1, 400)).Any(), "fires only once per occurrence");
            var monthly = new Reminder { time = "09:00", repeat = "monthly", date = "2026-12-01", dayOfMonth = 31 };
            Check(Scheduler.OccursOn(monthly, new DateTime(2027, 2, 28)) && !Scheduler.OccursOn(monthly, new DateTime(2027, 2, 27)), "monthly on the 31st uses the last day of short months");
            var once = new Reminder { time = "19:00", repeat = "once", date = "2026-12-18" };
            Check(Scheduler.OccursOn(once, new DateTime(2026, 12, 18)) && !Scheduler.OccursOn(once, new DateTime(2026, 12, 25)), "one-time reminder only on its date");
            var daily = new Reminder { time = "11:00", repeat = "daily", date = "2026-12-01" };
            Check(Scheduler.OccursOn(daily, new DateTime(2028, 6, 3)) && !Scheduler.OccursOn(daily, new DateTime(2026, 11, 1)), "daily reminder every day from its start");
        }

        static void RoundTripChecks()
        {
            string json = Store.Json().Serialize(Store.Data);
            var back = Store.Json().Deserialize<AppData>(json);
            Check(back.reminders.Count == Store.Data.reminders.Count && back.templates.Count == Store.Data.templates.Count, "data survives save + load");
            var msg = (Dictionary<string, object>)Store.Json().DeserializeObject("{\"type\":\"save\",\"state\":" + json + "}");
            var converted = Store.Json().ConvertToType<AppData>(msg["state"]);
            Check(converted.reminders.Count == Store.Data.reminders.Count && converted.reminders.Any(r => r.days.Count > 0 && r.style.bg.StartsWith("#")),
                "UI save message converts to reminders");
        }

        static async Task Sequence(MainWindow win, Task rendered, List<string> jsErrors, string dir)
        {
            try
            {
                var first = await Task.WhenAny(rendered, Task.Delay(90000));
                Check(first == rendered, "UI loaded in WebView2 and rendered");
                if (first != rendered) return;
                await Task.Delay(1500);
                await Shot(win, dir, "ui-1-week.png");
                await Step(win, dir, "__ghost.view('calendar')", "ui-2-calendar.png");
                await Step(win, dir, "__ghost.selectDay('2026-12-18')", "ui-3-calendar-day.png");
                await Step(win, dir, "__ghost.view('templates')", "ui-4-templates.png");
                await Step(win, dir, "__ghost.view('week'); __ghost.editFirst()", "ui-5-edit-reminder.png");
                await Step(win, dir, "__ghost.closeAll(); __ghost.newReminder()", "ui-6-new-reminder.png");
                await Step(win, dir, "__ghost.closeAll(); __ghost.settings()", "ui-7-settings.png");
                await win.RunScript("__ghost.closeAll()");

                // UI -> app -> data.json
                int before = Store.Data.reminders.Count;
                string shown = await win.RunScript("__ghost.count()");
                Check(shown == before.ToString(), "UI shows all reminders (" + shown + " of " + before + ")");
                await win.RunScript("__ghost.newReminder(); var m=document.getElementById('edMsg'); m.value='Added by the self-test'; " +
                                    "m.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('edSave').click();");
                await Task.Delay(1000);
                Check(Store.Data.reminders.Count == before + 1 && Store.Data.reminders.Any(r => r.message == "Added by the self-test"), "saving in the UI updates the app");
                Check(File.ReadAllText(Paths.DataFile).Contains("Added by the self-test"), "saved reminder is written to data.json");
                await Shot(win, dir, "ui-8-after-save.png");

                // Pop-ups
                var g1 = PopupManager.Show("Time to wrap up!", new PopStyle { bg = "#FF7A1A", fg = "#FFFFFF", size = "l" }, DateTime.Now, false);
                await Task.Delay(1200);
                Check(g1.Forms.Count == Screen.AllScreens.Length, "one pop-up per screen (" + g1.Forms.Count + ")");
                Check(g1.Forms.All(f => f.Visible && Native.IsTopmost(f.Handle)), "pop-up is visible and always on top");
                ScreenShot(dir, "popup-1-on-top-of-app.png");
                g1.Forms[0].Close();
                await Task.Delay(300);
                Check(!g1.Closed && !g1.Forms[0].IsDisposed && g1.Forms[0].Visible, "pop-up can't be closed except with its button");
                g1.Dismiss();
                await Task.Delay(300);
                Check(g1.Forms.All(f => f.IsDisposed), "\"OK, got it\" closes it on every screen");

                var g2 = PopupManager.Show("Take out the trash", new PopStyle { bg = "#1F2937", fg = "#FFE066", size = "xl" }, DateTime.Now, true);
                await Task.Delay(900);
                ScreenShot(dir, "popup-2-xl-test.png");
                g2.Dismiss();
                var g3 = PopupManager.Show("This is a much longer reminder, to check that long text wraps nicely onto several lines and still fits on the screen without being cut off.",
                    new PopStyle { bg = "#FFFFFF", fg = "#111827", size = "m" }, DateTime.Now, false);
                await Task.Delay(900);
                ScreenShot(dir, "popup-3-long-text.png");
                g3.Dismiss();

                // A real reminder, scheduled for the next minute, through the real scheduler.
                var now = DateTime.Now;
                var target = new DateTime(now.Year, now.Month, now.Day, now.Hour, now.Minute, 0).AddMinutes(1);
                if ((target - now).TotalSeconds < 10) target = target.AddMinutes(1);
                var probe = new Reminder
                {
                    id = "selftest-schedule", message = "This reminder was scheduled by the self-test", time = target.ToString("HH:mm"),
                    repeat = "once", date = target.ToString("yyyy-MM-dd"), style = new PopStyle { bg = "#6D5EF5", fg = "#FFFFFF", size = "l" }, createdAt = 1,
                };
                Store.Data.reminders.Add(probe);
                var fired = new TaskCompletionSource<DateTime>();
                var scheduler = new Scheduler();
                scheduler.Due += (rem, at) =>
                {
                    if (rem.id != probe.id) return;
                    fired.TrySetResult(DateTime.Now);
                    PopupManager.Show(rem.message, rem.style, at, false);
                };
                scheduler.Start();
                Line("waiting for the reminder scheduled at " + target.ToString("HH:mm:ss") + " ...");
                var done = await Task.WhenAny(fired.Task, Task.Delay(target - DateTime.Now + TimeSpan.FromSeconds(20)));
                if (done == fired.Task)
                {
                    double late = (fired.Task.Result - target).TotalSeconds;
                    Check(late >= 0 && late < 2.5, "scheduled reminder popped up on time (" + late.ToString("0.00") + " s after " + target.ToString("HH:mm:ss") + ")");
                    await Task.Delay(900);
                    ScreenShot(dir, "popup-4-scheduled.png");
                }
                else Check(false, "scheduled reminder never popped up");
                scheduler.Dispose();
                PopupManager.CloseAll();

                Check(jsErrors.Count == 0, "no JavaScript errors" + (jsErrors.Count > 0 ? ": " + string.Join(" | ", jsErrors) : ""));
            }
            catch (Exception ex) { Check(false, "self-test crashed: " + ex); }
            finally
            {
                Finish(dir);
                Application.Exit();
            }
        }

        static async Task Step(MainWindow win, string dir, string js, string file)
        {
            try { await win.RunScript(js); } catch (Exception ex) { Check(false, "script " + js + ": " + ex.Message); }
            await Task.Delay(700);
            await Shot(win, dir, file);
        }

        static async Task Shot(MainWindow win, string dir, string file)
        {
            try { await win.CapturePng(Path.Combine(dir, file)); Line("saved " + file); }
            catch (Exception ex) { Check(false, "screenshot " + file + ": " + ex.Message); }
        }

        static void ScreenShot(string dir, string file)
        {
            try
            {
                var b = SystemInformation.VirtualScreen;
                using (var bmp = new Bitmap(b.Width, b.Height))
                {
                    using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(b.Left, b.Top, 0, 0, b.Size);
                    bmp.Save(Path.Combine(dir, file), ImageFormat.Png);
                }
                Line("saved " + file);
            }
            catch (Exception ex) { Check(false, "screen capture " + file + ": " + ex.Message); }
        }

        static void Finish(string dir)
        {
            lock (Gate)
            {
                if (finished) return;
                finished = true;
                watchdog?.Dispose();
                try
                {
                    File.WriteAllText(Path.Combine(dir, "result.txt"), (ok ? "PASS" : "FAIL") + Environment.NewLine + Report);
                    if (File.Exists(Paths.LogFile)) File.Copy(Paths.LogFile, Path.Combine(dir, "app-log.txt"), true);
                }
                catch { }
            }
        }
    }
}
