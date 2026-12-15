using System.Collections.Generic;

namespace GhostPop
{
    // Property names are camelCase on purpose: they map 1:1 to the JSON the UI (ui/app.js) uses.

    public class PopStyle
    {
        public string bg { get; set; } = "#6D5EF5";
        public string fg { get; set; } = "#FFFFFF";
        public string size { get; set; } = "l";   // s | m | l | xl
    }

    public class Reminder
    {
        public string id { get; set; }
        public string message { get; set; } = "";
        public string time { get; set; } = "09:00";     // HH:mm, 24h, local time
        public string repeat { get; set; } = "once";    // once | daily | weekly | monthly
        public string date { get; set; }                // yyyy-MM-dd: the day for "once", the start day otherwise
        public List<int> days { get; set; } = new List<int>();   // weekly: 0 = Sunday ... 6 = Saturday
        public int dayOfMonth { get; set; } = 1;        // monthly
        public PopStyle style { get; set; } = new PopStyle();
        public long createdAt { get; set; }
    }

    public class Template
    {
        public string id { get; set; }
        public string name { get; set; } = "";
        public string message { get; set; } = "";
        public PopStyle style { get; set; } = new PopStyle();
    }

    public class Settings
    {
        public bool sound { get; set; } = true;
        public bool allScreens { get; set; } = true;
        public int autoCloseMinutes { get; set; } = 60;
        public bool welcomeDismissed { get; set; }
        public bool trayTipShown { get; set; }
    }

    public class AppData
    {
        public int version { get; set; } = 1;
        public List<Reminder> reminders { get; set; } = new List<Reminder>();
        public List<Template> templates { get; set; } = new List<Template>();
        public Settings settings { get; set; } = new Settings();
    }
}
