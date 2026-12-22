# Tandem penceresi: Windows'un WebView2 bileseniyle, baslik cubugu olmadan acilir.
# Kucult / buyut / kapat dugmelerini sayfanin kendisi cizer ve buraya ileti gonderir;
# pencere, sayfadaki "surukleme bolgesi"nden (ust satirlar) tasinir.
# Sunucu bu betigi baslatir; hata olursa sifirdan farkli kodla cikar ve sunucu Edge penceresine duser.
param(
  [Parameter(Mandatory = $true)][string]$Url,
  [Parameter(Mandatory = $true)][string]$DataDir,
  [Parameter(Mandatory = $true)][string]$Sdk,
  [string]$Icon = ''
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$core = Join-Path $Sdk 'Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $Sdk 'Microsoft.Web.WebView2.WinForms.dll'
Add-Type -Path $core
Add-Type -Path $forms

$source = @'
using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

public class DuoWindow : Form
{
    [StructLayout(LayoutKind.Sequential)]
    struct RECT { public int left, top, right, bottom; }

    [DllImport("user32.dll")]
    static extern int GetSystemMetrics(int index);
    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
    [DllImport("user32.dll")]
    static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SetCurrentProcessExplicitAppUserModelID(string id);
    [DllImport("user32.dll")]
    static extern bool IsZoomed(IntPtr hwnd);

    // Gorev cubugu bu sureci "PowerShell" olarak degil, kendi kimligiyle tanisin:
    // boylece dugmede pencerenin kendi simgesi gorunur ve PowerShell pencereleriyle gruplanmaz.
    public static void Prepare()
    {
        try { SetCurrentProcessExplicitAppUserModelID("bktsakay.Tandem"); } catch { }
    }

    readonly WebView2 view = new WebView2();
    readonly string url;
    readonly string dataDir;
    readonly string origin;
    NotifyIcon tray;
    bool trayMode;     // pencere kapatilinca sistem tepsisine kuculur (Ayarlar > Genel)
    bool exiting;      // tepsi menusunden ya da sayfadan gercek cikis istendi
    bool trayHintShown;
    string trayOpen = "Tandem", trayQuit = "Exit", trayHint = "Tandem";
    Rectangle normal;                 // buyutulmemis haldeki konum ve boyut
    FormWindowState lastState = FormWindowState.Normal;
    bool restoring;

    public DuoWindow(string url, string dataDir, string icon)
    {
        this.url = url;
        this.dataDir = dataDir;
        Uri u = new Uri(url);
        origin = u.Scheme + "://" + u.Authority + "/";
        Text = "Tandem";
        BackColor = Color.FromArgb(25, 25, 25);
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1296, 900); // ClientSize degil: WinForms onu geri donuste baslik payiyla yeniden hesaplar
        MinimumSize = new Size(760, 500);
        try { if (icon.Length > 0) Icon = new Icon(icon); } catch { }
        view.Dock = DockStyle.Fill;
        view.DefaultBackgroundColor = Color.FromArgb(25, 25, 25);
        Controls.Add(view);
        LoadBounds();
        Load += delegate
        {
            Init();
            // Sunucu bu sureci konsolu gizleyerek baslatir; Windows ilk gosterme istegini de gizli sayar.
            // Bu yuzden pencere yuklendikten sonra acikca gosterilir.
            BeginInvoke((MethodInvoker)delegate
            {
                int cmd = WindowState == FormWindowState.Maximized ? 3 : 5;
                ShowWindow(Handle, cmd);
                ShowWindow(Handle, cmd);
                SetForegroundWindow(Handle);
            });
        };
        FormClosing += delegate (object o, FormClosingEventArgs e)
        {
            // Tepsi kipinde pencereyi kapatmak yalniz gizler; cikis tepsi menusunden yapilir.
            if (trayMode && !exiting && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; HideToTray(); return; }
            SaveBounds();
            if (tray != null) { tray.Visible = false; tray.Dispose(); }
        };
    }

    string BoundsFile { get { return Path.Combine(dataDir, "pencere.txt"); } }

    void LoadBounds()
    {
        try
        {
            string[] p = File.ReadAllText(BoundsFile).Split(',');
            Rectangle r = new Rectangle(int.Parse(p[0]), int.Parse(p[1]), int.Parse(p[2]), int.Parse(p[3]));
            bool visible = false;
            foreach (Screen s in Screen.AllScreens) if (s.WorkingArea.IntersectsWith(r)) visible = true;
            if (visible && r.Width >= 760 && r.Height >= 500)
            {
                Rectangle wa = Screen.FromRectangle(r).WorkingArea;
                r.Width = Math.Min(r.Width, wa.Width); r.Height = Math.Min(r.Height, wa.Height);
                r.X = Math.Max(wa.Left, Math.Min(r.X, wa.Right - r.Width)); r.Y = Math.Max(wa.Top, Math.Min(r.Y, wa.Bottom - r.Height));
                StartPosition = FormStartPosition.Manual; Bounds = r; normal = r;
            }
            if (p.Length > 4 && p[4] == "1") WindowState = FormWindowState.Maximized;
        }
        catch { }
    }

    void SaveBounds()
    {
        try
        {
            Rectangle r = WindowState == FormWindowState.Normal ? Bounds : (normal.Width > 0 ? normal : RestoreBounds);
            File.WriteAllText(BoundsFile, r.X + "," + r.Y + "," + r.Width + "," + r.Height + "," + (WindowState == FormWindowState.Maximized ? "1" : "0"));
        }
        catch { }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int on = 1;
        try { DwmSetWindowAttribute(Handle, 20, ref on, 4); } catch { } // koyu pencere cercevesi
    }

    // Baslik cubugunu kaldirir: istemci alani pencerenin en ustune kadar uzar.
    // Kenarlar yerinde kaldigi icin yeniden boyutlandirma, yaslama ve golge Windows'unkidir.
    protected override void WndProc(ref Message m)
    {
        if (m.Msg == 0x0083 && m.WParam != IntPtr.Zero)
        {
            RECT before = (RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT));
            base.WndProc(ref m);
            RECT r = (RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT));
            // Buyutulmus pencere ekranin disina cerceve kalinligi kadar tasar; ust kenar o kadar iceri alinir.
            // WindowState bu ileti sirasinda henuz guncellenmemis olabilir, o yuzden Windows'a sorulur.
            bool zoomed = IsZoomed(Handle) || WindowState == FormWindowState.Maximized;
            r.top = before.top + (zoomed ? GetSystemMetrics(33) + GetSystemMetrics(92) : 0);
            Marshal.StructureToPtr(r, m.LParam, false);
            m.Result = IntPtr.Zero;
            return;
        }
        base.WndProc(ref m);
    }

    // Baslik cubugu kaldirildigi icin WinForms, buyutmeden geri donerken boyutu yanlis hesaplar
    // (pencere her seferinde buyur). Buyutulmemis boyut burada izlenir ve geri donuste yeniden uygulanir.
    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        if (WindowState == FormWindowState.Normal)
        {
            if (lastState != FormWindowState.Normal && normal.Width > 0)
            {
                // WinForms kendi (yanlis) boyutunu uyguladiktan sonra dogrusu geri konur.
                restoring = true;
                Rectangle target = normal;
                BeginInvoke((MethodInvoker)delegate { Bounds = target; normal = target; restoring = false; });
            }
            else if (!restoring) normal = Bounds;
        }
        lastState = WindowState;
    }
    protected override void OnMove(EventArgs e)
    {
        base.OnMove(e);
        if (WindowState == FormWindowState.Normal && lastState == FormWindowState.Normal && !restoring) normal = Bounds;
    }

    void SendState()
    {
        try { view.CoreWebView2.PostWebMessageAsString(WindowState == FormWindowState.Maximized ? "maximized" : "normal"); } catch { }
    }

    void EnsureTray()
    {
        if (tray != null) return;
        tray = new NotifyIcon();
        tray.Icon = Icon ?? SystemIcons.Application;
        tray.Text = "Tandem";
        tray.BalloonTipClicked += delegate { Raise(); };
        tray.MouseClick += delegate (object o, MouseEventArgs e) { if (e.Button == MouseButtons.Left) Raise(); };
        tray.Visible = true;
    }

    // Tepsi simgesinin sag tik menusu; yazilar sayfadan (arayuz diline gore) gelir.
    void BuildTrayMenu()
    {
        EnsureTray();
        ContextMenuStrip menu = new ContextMenuStrip();
        menu.Items.Add(trayOpen, null, delegate { Raise(); });
        menu.Items.Add(trayQuit, null, delegate { exiting = true; Close(); });
        tray.ContextMenuStrip = menu;
    }

    void HideToTray()
    {
        BuildTrayMenu();
        SaveBounds();
        Hide();
        if (!trayHintShown) { trayHintShown = true; tray.ShowBalloonTip(5000, "Tandem", trayHint, ToolTipIcon.None); }
    }

    // Pencereyi gosterir ve one getirir (tepsiden, bildirimden ya da kisayol yeniden acilinca).
    void Raise()
    {
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        try { SetForegroundWindow(Handle); } catch { }
    }

    void ShowTip(string title, string body)
    {
        EnsureTray();
        tray.ShowBalloonTip(6000, title ?? "Tandem", string.IsNullOrEmpty(body) ? " " : body, ToolTipIcon.None);
    }

    async void Init()
    {
        try
        {
            CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(dataDir, "webview2"), null);
            await view.EnsureCoreWebView2Async(env);
            CoreWebView2 web = view.CoreWebView2;
            web.Settings.IsNonClientRegionSupportEnabled = true; // CSS app-region: drag ile tasima
            web.Settings.IsStatusBarEnabled = false;
            web.Settings.IsZoomControlEnabled = true;
            web.WebMessageReceived += delegate (object o, CoreWebView2WebMessageReceivedEventArgs a)
            {
                string msg = a.TryGetWebMessageAsString();
                if (msg == "min") WindowState = FormWindowState.Minimized;
                else if (msg == "max") WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
                else if (msg == "close") { if (trayMode) HideToTray(); else Close(); }
                else if (msg == "quit") { exiting = true; Close(); }
                else if (msg == "show") Raise();
                else if (msg == "state") SendState();
                else if (msg != null && msg.StartsWith("tray:"))
                {
                    // "tray:on|<Ac>|<Cikis>|<ipucu>" ya da "tray:off"
                    string[] parts = msg.Substring(5).Split('|');
                    trayMode = parts[0] == "on";
                    if (parts.Length > 3) { trayOpen = parts[1]; trayQuit = parts[2]; trayHint = parts[3]; }
                    if (trayMode) BuildTrayMenu();
                    else if (tray != null) tray.ContextMenuStrip = null;
                }
            };
            // Sayfa disina giden baglantilar varsayilan tarayicida acilir.
            web.NewWindowRequested += delegate (object o, CoreWebView2NewWindowRequestedEventArgs a)
            {
                a.Handled = true;
                if (a.Uri.StartsWith("https://") || a.Uri.StartsWith("http://")) { try { System.Diagnostics.Process.Start(a.Uri); } catch { } }
            };
            web.NavigationStarting += delegate (object o, CoreWebView2NavigationStartingEventArgs a)
            {
                if (!a.Uri.StartsWith(origin)) a.Cancel = true;
            };
            web.PermissionRequested += delegate (object o, CoreWebView2PermissionRequestedEventArgs a)
            {
                bool ours = a.Uri.StartsWith(origin);
                if (ours && (a.PermissionKind == CoreWebView2PermissionKind.Notifications || a.PermissionKind == CoreWebView2PermissionKind.ClipboardRead))
                    a.State = CoreWebView2PermissionState.Allow;
            };
            web.NotificationReceived += delegate (object o, CoreWebView2NotificationReceivedEventArgs a)
            {
                a.Handled = true;
                ShowTip(a.Notification.Title, a.Notification.Body);
            };
            Resize += delegate { SendState(); };
            web.Navigate(url);
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("WebView2: " + ex.Message);
            Environment.Exit(3);
        }
    }
}
'@

Add-Type -TypeDefinition $source -ReferencedAssemblies @('System.Windows.Forms', 'System.Drawing', $core, $forms)
[System.Windows.Forms.Application]::EnableVisualStyles()
[DuoWindow]::Prepare()
$form = New-Object DuoWindow($Url, $DataDir, $Icon)
[System.Windows.Forms.Application]::Run($form)
