using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows.Forms;

namespace GhostPop
{
    /// <summary>
    /// Checks every second whether a reminder is due. Recurrence rules must match occursOn() in ui/app.js.
    /// </summary>
    sealed class Scheduler : IDisposable
    {
        /// <summary>If the PC was asleep or busy, reminders missed by up to this long still pop up; older ones are skipped.</summary>
        public static readonly TimeSpan CatchUp = TimeSpan.FromMinutes(10);

        readonly Timer timer = new Timer { Interval = 1000 };
        DateTime lastCheck;

        public event Action<Reminder, DateTime> Due;

        public void Start()
        {
            lastCheck = DateTime.Now;
            timer.Tick += (s, e) => Tick();
            timer.Start();
        }

        void Tick()
        {
            var now = DateTime.Now;
            if (now < lastCheck) { lastCheck = now; return; } // clock was moved back (or DST ended)
            var from = lastCheck;
            if (now - from > CatchUp) from = now - CatchUp;
            lastCheck = now;

            foreach (var r in Store.Data.reminders.ToList())
            {
                foreach (var at in OccurrencesBetween(r, from, now))
                {
                    try { Due?.Invoke(r, at); }
                    catch (Exception ex) { Log.Error("Showing reminder " + r.id + " failed", ex); }
                }
            }
        }

        /// <summary>Occurrence times in (fromExclusive, toInclusive].</summary>
        public static IEnumerable<DateTime> OccurrencesBetween(Reminder r, DateTime fromExclusive, DateTime toInclusive)
        {
            if (!TryParseTime(r.time, out var timeOfDay)) yield break;
            for (var day = fromExclusive.Date; day <= toInclusive.Date; day = day.AddDays(1))
            {
                if (!OccursOn(r, day)) continue;
                var at = day + timeOfDay;
                if (at > fromExclusive && at <= toInclusive) yield return at;
            }
        }

        public static bool OccursOn(Reminder r, DateTime day)
        {
            day = day.Date;
            bool hasStart = TryParseDate(r.date, out var start);
            switch (r.repeat)
            {
                case "once":
                    return hasStart && day == start;
                case "daily":
                    return !hasStart || day >= start;
                case "weekly":
                    return (!hasStart || day >= start) && r.days != null && r.days.Contains((int)day.DayOfWeek);
                case "monthly":
                    if (hasStart && day < start) return false;
                    int target = Math.Min(Math.Max(1, r.dayOfMonth), DateTime.DaysInMonth(day.Year, day.Month));
                    return day.Day == target;
                default:
                    return false;
            }
        }

        public static bool TryParseTime(string s, out TimeSpan timeOfDay)
        {
            timeOfDay = TimeSpan.Zero;
            if (s == null || !DateTime.TryParseExact(s, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var t)) return false;
            timeOfDay = t.TimeOfDay;
            return true;
        }

        public static bool TryParseDate(string s, out DateTime date)
        {
            return DateTime.TryParseExact(s ?? "", "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date);
        }

        public void Dispose()
        {
            timer.Stop();
            timer.Dispose();
        }
    }
}
