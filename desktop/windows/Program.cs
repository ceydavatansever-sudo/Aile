using System.Diagnostics;
using System.Drawing;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AilemDesktop;

internal static class Program
{
    internal const string Origin = "https://ceydavatansever-sudo.github.io";
    internal const string PathName = "/Aile/Ailem_8_3.html";
    internal const string Page = Origin + PathName;
    internal static bool SecureUrl(string? value, out Uri? uri) =>
        Uri.TryCreate(value, UriKind.Absolute, out uri) && uri.Scheme == Uri.UriSchemeHttps &&
        !string.IsNullOrEmpty(uri.Host) && string.IsNullOrEmpty(uri.UserInfo);
    internal static bool Trusted(string? value) =>
        SecureUrl(value, out var u) && u!.Host.Equals("ceydavatansever-sudo.github.io", StringComparison.OrdinalIgnoreCase) &&
        u.Port == 443 && u.AbsolutePath == PathName;
    internal static bool BrowserCommand(string? value) => SecureUrl(value,out var u) && u!.AbsoluteUri == Origin + "/Aile/browser-native";
    internal static bool MiniUrl(string? value) =>
        SecureUrl(value,out var u) && u!.Host.Equals("chatgpt.com",StringComparison.OrdinalIgnoreCase) && u.Port==443 && u.AbsolutePath=="/" && u.Fragment=="#ailem-mini";
    internal static bool ChatUrl(string? value) =>
        SecureUrl(value,out var u) && u!.Port==443 && (u.Host.Equals("chatgpt.com",StringComparison.OrdinalIgnoreCase) || u.Host.Equals("auth.openai.com",StringComparison.OrdinalIgnoreCase) || u.Host.Equals("auth0.openai.com",StringComparison.OrdinalIgnoreCase));
    internal static bool DownloadUri(string? value) =>
        value != null && (value.StartsWith("blob:" + Origin + "/", StringComparison.Ordinal) ||
        value.StartsWith("data:application/json", StringComparison.OrdinalIgnoreCase) ||
        value.StartsWith("data:application/octet-stream", StringComparison.OrdinalIgnoreCase) ||
        value.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase) ||
        value.StartsWith("data:audio/", StringComparison.OrdinalIgnoreCase) ||
        value.StartsWith("data:video/", StringComparison.OrdinalIgnoreCase));

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Contains("--self-test"))
        {
            var tests = Trusted(Page) && Trusted(Page+"?v=1") && !Trusted("http://ceydavatansever-sudo.github.io"+PathName) &&
                !Trusted("https://ceydavatansever-sudo.github.io.evil.invalid"+PathName) &&
                !Trusted("https://evil.invalid@ceydavatansever-sudo.github.io"+PathName) &&
                !Trusted(Origin+"/Aile/Ailem_9_0.html") && !Trusted("https://ceydavatansever-sudo.github.io:444"+PathName) &&
                MiniUrl("https://chatgpt.com/#ailem-mini") && !MiniUrl("https://chatgpt.com.evil.invalid/#ailem-mini") && ChatUrl("https://auth.openai.com/") && !ChatUrl("https://evil.invalid/") &&
                DownloadUri("blob:"+Origin+"/test") && !DownloadUri("blob:https://evil.invalid/test") && !DownloadUri("https://evil.invalid/test");
            return tests && BrowserWindow.SelfTest() && BrowserCommand(Origin+"/Aile/browser-native") && !BrowserCommand(Origin+"/Aile/browser-native?x=1") ? 0 : 1;
        }
        ApplicationConfiguration.Initialize();
        Application.Run(new MainWindow());
        return 0;
    }
}

internal sealed class MainWindow : Form
{
    private readonly WebView2 web = new() { Dock = DockStyle.Fill };
    private readonly Panel error = new() { Dock = DockStyle.Fill, BackColor = Color.FromArgb(244,247,246), Visible = false };
    private readonly Label status = new() { AutoSize=false, TextAlign=ContentAlignment.MiddleCenter, Dock=DockStyle.Top, Height=105, Font=new Font("Segoe UI",12) };
    private bool initializing;
    private Panel? chatPanel;
    private WebView2? chatWeb;
    private bool chatOpening;
    private void CloseMini(){
        var panel=chatPanel;chatPanel=null;chatWeb?.Dispose();chatWeb=null;if(panel!=null){Controls.Remove(panel);panel.Dispose();}
    }
    private void LayoutMini(){
        if(chatPanel==null)return;var w=Math.Min(460,Math.Max(250,ClientSize.Width-24));var h=Math.Min(650,Math.Max(300,ClientSize.Height-54));
        chatPanel.Size=new Size(w,h);chatPanel.Location=new Point(Math.Max(0,ClientSize.Width-w-12),Math.Max(30,ClientSize.Height-h-12));
        chatPanel.BringToFront();
    }
    private async Task OpenMini(){
        if(chatOpening)return;if(chatPanel!=null){chatPanel.BringToFront();return;}
        chatOpening=true;
        try{
            var panel=new Panel{BorderStyle=BorderStyle.FixedSingle,BackColor=Color.White};chatPanel=panel;
            var bar=new FlowLayoutPanel{Dock=DockStyle.Top,Height=40,FlowDirection=FlowDirection.RightToLeft,Padding=new Padding(3)};
            var close=new Button{Text="Kapat",Width=70};close.Click+=(_,_)=>CloseMini();
            var browser=new Button{Text="Tarayıcıda aç",Width=115};browser.Click+=(_,_)=>OpenExternal("https://chatgpt.com/");
            var label=new Label{Text="ChatGPT",TextAlign=ContentAlignment.MiddleLeft,Width=75,Height=28};
            bar.Controls.Add(close);bar.Controls.Add(browser);bar.Controls.Add(label);
            var mini=new WebView2{Dock=DockStyle.Fill};chatWeb=mini;panel.Controls.Add(mini);panel.Controls.Add(bar);Controls.Add(panel);LayoutMini();
            var folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Ailem","ChatGPTWebView");
            var env=await CoreWebView2Environment.CreateAsync(userDataFolder:folder);
            if(chatPanel!=panel)return;
            await mini.EnsureCoreWebView2Async(env);
            if(chatPanel!=panel)return;
            var core=mini.CoreWebView2;
            core.Settings.AreDevToolsEnabled=false;core.Settings.AreHostObjectsAllowed=false;core.Settings.IsWebMessageEnabled=false;
            core.Settings.IsGeneralAutofillEnabled=false;core.Settings.IsPasswordAutosaveEnabled=false;
            core.NavigationStarting+=(_,e)=>{if(!Program.ChatUrl(e.Uri)){e.Cancel=true;if(e.IsUserInitiated&&!e.IsRedirected)OpenExternal(e.Uri);}};
            core.NewWindowRequested+=(_,e)=>{e.Handled=true;if(e.IsUserInitiated){if(Program.ChatUrl(e.Uri))core.Navigate(e.Uri);else OpenExternal(e.Uri);}};
            core.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;
            core.DownloadStarting+=(_,e)=>e.Cancel=true;
            core.ServerCertificateErrorDetected+=(_,e)=>e.Action=CoreWebView2ServerCertificateErrorAction.Cancel;
            core.Navigate("https://chatgpt.com/");
        }catch{CloseMini();MessageBox.Show(this,"Küçük ChatGPT penceresi açılamadı. Normal tarayıcı bağlantısını kullan.","Ailem");}
        finally{chatOpening=false;}
    }
    private readonly ToolStripMenuItem forgetPasswords = new("Kaydedilen şifreleri unut") { Enabled = false };

    // Give the existing dynamically rendered family-password form a stable
    // identity for the built-in password manager. Do not read password values.
    private const string LoginFormMetadata = """
        (() => {
          if (window.top !== window || location.origin !== "https://ceydavatansever-sudo.github.io" ||
              location.pathname !== "/Aile/Ailem_8_3.html") return;
          window.__ailemNative = {platform:"windows",version:"8.9.1",browser:1};
          const annotate = () => {
            const pw = document.querySelector('form.login input[autocomplete="current-password"][placeholder="Aile şifreni yaz"]');
            if (!pw || !pw.form || pw.form.querySelector('h2')?.textContent !== 'Aile şifresini gir') return;
            if (!pw.id) pw.id = "ailem-family-password";
            if (!pw.name) pw.name = "family-password";
            if (!pw.form.id) pw.form.id = "ailem-family-login";
            if (!pw.form.name) pw.form.name = "ailem-family-login";
            const label = pw.previousElementSibling;
            if (label?.tagName === "LABEL" && !label.htmlFor) label.htmlFor = pw.id;
          };
          const observer = new MutationObserver(annotate);
          observer.observe(document, { childList: true, subtree: true });
          annotate();
        })();
        """;

    internal MainWindow()
    {
        Text="Ailem"; ClientSize=new Size(1080,760); MinimumSize=new Size(420,560);
        StartPosition=FormStartPosition.CenterScreen;
        try { Icon=System.Drawing.Icon.ExtractAssociatedIcon(Environment.ProcessPath!); } catch { }
        Controls.Add(web); Controls.Add(error);
        var menu = new MenuStrip();
        var passwords = new ToolStripMenuItem("Şifreler");
        passwords.DropDownItems.Add(forgetPasswords);
        forgetPasswords.Click += async (_,_) => await ForgetPasswords();
        menu.Items.Add(passwords);
        var browserMenu = new ToolStripMenuItem("Ailem Browser"); browserMenu.Click+=(_,_)=>OpenBrowser(); menu.Items.Add(browserMenu);
        MainMenuStrip = menu;
        Controls.Add(menu);
        var retry=new Button {Text="Tekrar dene", Width=150, Height=38, Anchor=AnchorStyles.Top};
        var runtime=new LinkLabel {Text="Microsoft WebView2 çalışma ortamı", AutoSize=true, Anchor=AnchorStyles.Top};
        retry.Click += async (_,_) => {if(web.CoreWebView2!=null) Navigate(); else await InitializeWeb();};
        runtime.LinkClicked += (_,_)=>OpenExternal("https://developer.microsoft.com/microsoft-edge/webview2/");
        var layout=new FlowLayoutPanel {Dock=DockStyle.Fill, FlowDirection=FlowDirection.TopDown, WrapContents=false, Padding=new Padding(24), AutoScroll=true};
        layout.Controls.Add(status); layout.Controls.Add(retry); layout.Controls.Add(runtime);
        error.Controls.Add(layout);
        layout.SizeChanged += (_,_)=>status.Width=Math.Max(180,layout.ClientSize.Width-60);
        Shown+=async (_,_)=>await InitializeWeb();
        Resize+=(_,_)=>LayoutMini();FormClosed+=(_,_)=>CloseMini();
    }
    private BrowserWindow? browserWindow;
    private void OpenBrowser(){if(browserWindow!=null&&!browserWindow.IsDisposed){browserWindow.Activate();return;}browserWindow=new BrowserWindow();browserWindow.Show(this);}
    private void ShowError(string message)
    {
        status.Text=message;error.Visible=true;error.BringToFront();
    }
    private void Navigate()
    {
        error.Visible=false;web.CoreWebView2.Navigate(Program.Page);
    }
    private static void OpenExternal(string? url)
    {
        if (!Program.SecureUrl(url,out var u)) return;
        try {Process.Start(new ProcessStartInfo(u!.AbsoluteUri){UseShellExecute=true});}
        catch {MessageBox.Show("Bağlantı açılamadı.","Ailem");}
    }
    private async Task ForgetPasswords()
    {
        if (web.CoreWebView2 == null || !forgetPasswords.Enabled) return;
        if (MessageBox.Show(this, "Bu Windows kullanıcısının Ailem uygulamasına kaydettiği şifreler unutulacak. Mesajlar ve aile kasası silinmeyecek. Devam edilsin mi?",
            "Ailem – Şifreler", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
        forgetPasswords.Enabled = false;
        try
        {
            await web.CoreWebView2.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.PasswordAutosave);
            MessageBox.Show(this, "Kaydedilmiş şifreler unutuldu. Alanı yeniden açtığında şifreni elle gir.", "Ailem – Şifreler");
        }
        catch { MessageBox.Show(this, "Şifreler unutulamadı. Tekrar dene.", "Ailem – Şifreler"); }
        finally { forgetPasswords.Enabled = true; }
    }
    private async Task InitializeWeb()
    {
        if(initializing)return; initializing=true;
        try
        {
            var local=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Ailem","DesktopWebView");
            var env=await CoreWebView2Environment.CreateAsync(userDataFolder:local);
            await web.EnsureCoreWebView2Async(env);
            var core=web.CoreWebView2;
            core.Settings.AreDevToolsEnabled=false;
            core.Settings.AreHostObjectsAllowed=false;
            core.Settings.IsWebMessageEnabled=false;
            core.Settings.IsGeneralAutofillEnabled=false;
            // Native WebView2 save/update prompt and password autofill; no app-owned password storage.
            core.Settings.IsPasswordAutosaveEnabled=true;
            await core.AddScriptToExecuteOnDocumentCreatedAsync(LoginFormMetadata);
            forgetPasswords.Enabled=true;
            core.NavigationStarting+=(sender,e)=>{
                if(Program.Trusted(e.Uri))return;
                if(Program.BrowserCommand(e.Uri)){e.Cancel=true;if(e.IsUserInitiated&&!e.IsRedirected&&Program.Trusted(core.Source))OpenBrowser();return;}
                if(Program.MiniUrl(e.Uri)){e.Cancel=true;if(e.IsUserInitiated)_=OpenMini();return;}
                e.Cancel=true;
                if(e.IsUserInitiated && !e.IsRedirected)OpenExternal(e.Uri);
            };
            core.FrameNavigationStarting+=(_,e)=>e.Cancel=true;
            core.NewWindowRequested+=(sender,e)=>{
                e.Handled=true;
                if(e.IsUserInitiated){if(Program.BrowserCommand(e.Uri)&&Program.Trusted(core.Source))OpenBrowser();else if(Program.MiniUrl(e.Uri))_=OpenMini();else OpenExternal(e.Uri);}
            };
            core.ServerCertificateErrorDetected+=(_,e)=>e.Action=CoreWebView2ServerCertificateErrorAction.Cancel;
            core.PermissionRequested+=(_,e)=>{
                // Let WebView2 ask the user for first-party microphone/notification access.
                if(!Program.Trusted(core.Source) || !Program.SecureUrl(e.Uri,out var u) ||
                   u!.Host!="ceydavatansever-sudo.github.io" || u.Port!=443 ||
                   (e.PermissionKind!=CoreWebView2PermissionKind.Microphone && e.PermissionKind!=CoreWebView2PermissionKind.Camera && e.PermissionKind!=CoreWebView2PermissionKind.Notifications))
                    e.State=CoreWebView2PermissionState.Deny;
            };
            core.DownloadStarting+=(_,e)=>{
                if(!Program.Trusted(core.Source) || !Program.DownloadUri(e.DownloadOperation.Uri)){e.Cancel=true;return;}
                var def=e.GetDeferral();
                BeginInvoke((Action)(()=>{
                    try {
                        using var save=new SaveFileDialog {Title="Ailem dosyasını kaydet", FileName=Path.GetFileName(e.ResultFilePath), Filter="Tüm dosyalar|*.*", OverwritePrompt=true};
                        if(save.ShowDialog(this)==DialogResult.OK){e.ResultFilePath=save.FileName;e.Handled=true;}
                        else e.Cancel=true;
                    } catch {e.Cancel=true;} finally {def.Complete();}
                }));
            };
            core.NavigationCompleted+=(_,e)=>{
                if(!e.IsSuccess && e.WebErrorStatus!=CoreWebView2WebErrorStatus.OperationCanceled)
                    ShowError("Ailem'e bağlanılamadı. İnternet bağlantını kontrol edip tekrar dene.");
                else if(e.IsSuccess && e.HttpStatusCode>=400)ShowError("Ailem sayfası şu an kullanılamıyor. Daha sonra tekrar dene.");
            };
            core.ProcessFailed+=(_,_)=>ShowError("WebView2 işlemi durdu. Ailem'i yeniden aç.");
            Navigate();
        }
        catch(Exception)
        {ShowError("Ailem başlatılamadı. Microsoft Edge WebView2 Runtime yüklü olduğunu kontrol et.");}
        finally {initializing=false;}
    }
}

