using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace GhostPop
{
    static class Paths
    {
        public static string DataDir
        {
            get
            {
                var overrideDir = Environment.GetEnvironmentVariable("GHOSTPOP_DATA_DIR");
                if (!string.IsNullOrEmpty(overrideDir)) return overrideDir;
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "GhostPop");
            }
        }
        public static string LocalDir => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GhostPop");
        public static string DataFile => Path.Combine(DataDir, "data.json");
        public static string BackupFile => Path.Combine(DataDir, "data.backup.json");
        public static string WebViewData => Path.Combine(LocalDir, "WebView2");
        public static string LogFile => Path.Combine(LocalDir, "log.txt");
    }

    /// <summary>Holds all reminders/templates/settings and saves them to %APPDATA%\GhostPop\data.json.</summary>
    static class Store
    {
        static readonly object Gate = new object();
        static readonly Regex HexColor = new Regex("^#[0-9a-fA-F]{6}$");
        static readonly HashSet<string> Repeats = new HashSet<string> { "once", "daily", "weekly", "monthly" };
        static readonly HashSet<string> Sizes = new HashSet<string> { "s", "m", "l", "xl" };

        public static AppData Data { get; private set; } = new AppData();

        public static JavaScriptSerializer Json() => new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 64 };

        public static void Load()
        {
            try
            {
                Directory.CreateDirectory(Paths.DataDir);
                if (File.Exists(Paths.DataFile))
                {
                    Data = Normalize(Json().Deserialize<AppData>(File.ReadAllText(Paths.DataFile, Encoding.UTF8)));
                    return;
                }
            }
            catch (Exception ex)
            {
                Log.Error("Could not read " + Paths.DataFile, ex);
                try { File.Copy(Paths.DataFile, Paths.DataFile + ".broken-" + DateTime.Now.ToString("yyyyMMdd-HHmmss"), true); } catch { }
                try
                {
                    if (File.Exists(Paths.BackupFile))
                    {
                        Data = Normalize(Json().Deserialize<AppData>(File.ReadAllText(Paths.BackupFile, Encoding.UTF8)));
                        Save();
                        return;
                    }
                }
                catch (Exception ex2) { Log.Error("Backup is unreadable too", ex2); }
            }
            Data = Seed();
            Save();
        }

        public static void Save()
        {
            lock (Gate)
            {
                try
                {
                    Directory.CreateDirectory(Paths.DataDir);
                    string json = Json().Serialize(Data);
                    string tmp = Paths.DataFile + ".tmp";
                    File.WriteAllText(tmp, json, new UTF8Encoding(false));
                    try
                    {
                        if (File.Exists(Paths.DataFile)) File.Replace(tmp, Paths.DataFile, Paths.BackupFile, true);
                        else File.Move(tmp, Paths.DataFile);
                    }
                    catch (Exception)
                    {
                        // Some drives/antivirus setups refuse File.Replace; fall back to a plain copy.
                        if (File.Exists(Paths.DataFile)) File.Copy(Paths.DataFile, Paths.BackupFile, true);
                        File.Copy(tmp, Paths.DataFile, true);
                        File.Delete(tmp);
                    }
                }
                catch (Exception ex) { Log.Error("Saving failed", ex); }
            }
        }

        /// <summary>Called when the UI sends its full state.</summary>
        public static void Replace(AppData incoming)
        {
            if (incoming == null) return;
            incoming = Normalize(incoming);
            incoming.settings.trayTipShown = Data.settings.trayTipShown; // owned by the host, not the UI
            Data = incoming;
            Save();
        }

        static AppData Normalize(AppData d)
        {
            if (d == null) d = new AppData();
            if (d.reminders == null) d.reminders = new List<Reminder>();
            if (d.templates == null) d.templates = new List<Template>();
            if (d.settings == null) d.settings = new Settings();
            if (d.settings.autoCloseMinutes < 1) d.settings.autoCloseMinutes = 60;
            if (d.settings.autoCloseMinutes > 24 * 60) d.settings.autoCloseMinutes = 24 * 60;
            d.reminders = d.reminders.Where(r => r != null && !string.IsNullOrEmpty(r.id)).ToList();
            foreach (var r in d.reminders)
            {
                r.message = r.message ?? "";
                if (!Scheduler.TryParseTime(r.time, out _)) r.time = "09:00";
                if (!Repeats.Contains(r.repeat ?? "")) r.repeat = "once";
                if (!Scheduler.TryParseDate(r.date, out _)) r.date = DateTime.Today.ToString("yyyy-MM-dd");
                r.days = (r.days ?? new List<int>()).Where(x => x >= 0 && x <= 6).Distinct().OrderBy(x => x).ToList();
                if (r.dayOfMonth < 1 || r.dayOfMonth > 31) r.dayOfMonth = 1;
                r.style = NormalizeStyle(r.style);
            }
            d.templates = d.templates.Where(t => t != null && !string.IsNullOrEmpty(t.id)).ToList();
            foreach (var t in d.templates)
            {
                t.name = t.name ?? "Template";
                t.message = t.message ?? "";
                t.style = NormalizeStyle(t.style);
            }
            return d;
        }

        public static PopStyle NormalizeStyle(PopStyle s)
        {
            if (s == null) s = new PopStyle();
            if (s.bg == null || !HexColor.IsMatch(s.bg)) s.bg = "#6D5EF5";
            if (s.fg == null || !HexColor.IsMatch(s.fg)) s.fg = "#FFFFFF";
            if (s.size == null || !Sizes.Contains(s.size)) s.size = "l";
            return s;
        }

        static AppData Seed()
        {
            var d = new AppData();
            d.templates.Add(new Template { id = "t1", name = "Wrap up", message = "Time to wrap up!", style = new PopStyle { bg = "#FF7A1A", fg = "#FFFFFF", size = "l" } });
            d.templates.Add(new Template { id = "t2", name = "Take a break", message = "Stand up, stretch and drink some water", style = new PopStyle { bg = "#12A594", fg = "#FFFFFF", size = "m" } });
            d.templates.Add(new Template { id = "t3", name = "Chores", message = "Take out the trash", style = new PopStyle { bg = "#1F2937", fg = "#FFE066", size = "l" } });
            return d;
        }
    }

    static class Log
    {
        static readonly object Gate = new object();

        public static void Info(string text) => Write("INFO  " + text);
        public static void Error(string text, Exception ex) => Write("ERROR " + text + (ex != null ? ": " + ex : ""));

        static void Write(string line)
        {
            try
            {
                lock (Gate)
                {
                    Directory.CreateDirectory(Paths.LocalDir);
                    var f = new FileInfo(Paths.LogFile);
                    if (f.Exists && f.Length > 512 * 1024) f.Delete();
                    File.AppendAllText(Paths.LogFile, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + "  " + line + Environment.NewLine);
                }
            }
            catch { /* logging must never crash the app */ }
        }
    }
}
