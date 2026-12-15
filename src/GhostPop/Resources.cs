using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Media;
using System.Reflection;
using System.Text;

namespace GhostPop
{
    static class Resources
    {
        public static byte[] Bytes(string name)
        {
            using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            {
                if (s == null) throw new InvalidOperationException("Missing resource " + name);
                using (var ms = new MemoryStream()) { s.CopyTo(ms); return ms.ToArray(); }
            }
        }

        public static string Text(string name) => Encoding.UTF8.GetString(Bytes(name));
    }

    static class AppIcon
    {
        static byte[] ico;
        static Bitmap png;
        static readonly Dictionary<int, Bitmap> Scaled = new Dictionary<int, Bitmap>();

        public static Icon Get(int size)
        {
            if (ico == null) ico = Resources.Bytes("ghost.ico");
            using (var ms = new MemoryStream(ico)) return new Icon(ms, size, size);
        }

        public static Bitmap Image(int size)
        {
            if (Scaled.TryGetValue(size, out var cached)) return cached;
            if (png == null)
            {
                // Copy into a standalone bitmap: GDI+ needs the source stream to stay open otherwise.
                using (var ms = new MemoryStream(Resources.Bytes("ghost.png")))
                using (var loaded = new Bitmap(ms))
                    png = new Bitmap(loaded);
            }
            Bitmap src = png;
            // Halve repeatedly first so the final downscale stays smooth.
            while (src.Width / 2 >= size * 2)
            {
                var half = Resize(src, src.Width / 2);
                if (src != png) src.Dispose();
                src = half;
            }
            var result = Resize(src, size);
            if (src != png) src.Dispose();
            Scaled[size] = result;
            return result;
        }

        static Bitmap Resize(Bitmap src, int size)
        {
            var b = new Bitmap(size, size, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
            using (var g = Graphics.FromImage(b))
            {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                g.SmoothingMode = SmoothingMode.HighQuality;
                g.DrawImage(src, new Rectangle(0, 0, size, size));
            }
            return b;
        }
    }

    /// <summary>A soft two-note chime, generated in memory (no sound files to ship).</summary>
    static class Chime
    {
        static byte[] wav;
        static SoundPlayer player; // kept alive so the sound isn't cut off by garbage collection

        public static void Play()
        {
            try
            {
                if (wav == null) wav = Build();
                player?.Dispose();
                player = new SoundPlayer(new MemoryStream(wav));
                player.Play();
            }
            catch (Exception ex)
            {
                Log.Error("Chime", ex);
                try { SystemSounds.Asterisk.Play(); } catch { }
            }
        }

        static byte[] Build()
        {
            const int rate = 44100;
            const double duration = 1.4;
            int n = (int)(rate * duration);
            var mix = new double[n];
            AddNote(mix, rate, 0.00, 880.00, 0.55);   // A5
            AddNote(mix, rate, 0.14, 1318.51, 0.50);  // E6
            using (var ms = new MemoryStream())
            using (var w = new BinaryWriter(ms))
            {
                int dataLen = n * 2;
                w.Write(Encoding.ASCII.GetBytes("RIFF")); w.Write(36 + dataLen); w.Write(Encoding.ASCII.GetBytes("WAVE"));
                w.Write(Encoding.ASCII.GetBytes("fmt ")); w.Write(16); w.Write((short)1); w.Write((short)1);
                w.Write(rate); w.Write(rate * 2); w.Write((short)2); w.Write((short)16);
                w.Write(Encoding.ASCII.GetBytes("data")); w.Write(dataLen);
                for (int i = 0; i < n; i++)
                {
                    double v = Math.Max(-1, Math.Min(1, mix[i] * 0.42));
                    w.Write((short)(v * short.MaxValue));
                }
                w.Flush();
                return ms.ToArray();
            }
        }

        static void AddNote(double[] mix, int rate, double start, double freq, double amp)
        {
            int s0 = (int)(start * rate);
            for (int i = s0; i < mix.Length; i++)
            {
                double t = (double)(i - s0) / rate;
                double env = Math.Min(1.0, t / 0.006) * Math.Exp(-t / 0.32);
                double wave = Math.Sin(2 * Math.PI * freq * t) + 0.22 * Math.Sin(2 * Math.PI * freq * 2 * t) + 0.06 * Math.Sin(2 * Math.PI * freq * 3 * t);
                mix[i] += amp * env * wave;
            }
        }
    }
}
