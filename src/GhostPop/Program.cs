using System;
using System.Linq;
using System.Threading;
using System.Windows.Forms;

namespace GhostPop
{
    static class Program
    {
        const string AppKey = "GhostPop-7f3c2a1e";
        public static readonly string Version = typeof(Program).Assembly.GetName().Version.ToString(3);

        /// <summary>
        ///   GhostPop.exe               open the window (or bring the running one to the front)
        ///   GhostPop.exe --background  start quietly in the tray (used when Windows starts)
        ///   GhostPop.exe --quit        stop the running GhostPop
        ///   GhostPop.exe --selftest D  automated check used by the build (writes screenshots to D)
        /// </summary>
        [STAThread]
        static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += (s, e) => Log.Error("Unhandled (UI thread)", e.Exception);
            AppDomain.CurrentDomain.UnhandledException += (s, e) => Log.Error("Unhandled", e.ExceptionObject as Exception);

            var flags = args.Select(a => a.Trim().ToLowerInvariant()).ToList();
            if (flags.Contains("--selftest"))
            {
                int i = flags.IndexOf("--selftest");
                string dir = i + 1 < args.Length ? args[i + 1] : "selftest";
                return SelfTest.Run(dir);
            }
            bool background = flags.Contains("--background");
            bool quit = flags.Contains("--quit");

            // Named events let a second launch talk to the copy that is already running.
            var showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\" + AppKey + "-show");
            var quitEvent = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\" + AppKey + "-quit");
            var mutex = new Mutex(true, @"Local\" + AppKey + "-instance", out bool firstInstance);

            if (!firstInstance)
            {
                if (quit) quitEvent.Set();
                else if (!background)
                {
                    Native.AllowSetForegroundWindow(Native.ASFW_ANY);
                    showEvent.Set();
                }
                return 0;
            }
            if (quit) return 0;

            Log.Info("GhostPop " + Version + " starting" + (background ? " in the background" : ""));
            Application.Run(new AgentContext(!background, showEvent, quitEvent));
            GC.KeepAlive(mutex);
            return 0;
        }
    }
}
