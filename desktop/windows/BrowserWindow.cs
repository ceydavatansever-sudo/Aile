using System.Drawing;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AilemDesktop;

internal sealed class BrowserWindow : Form
{
    internal const string Start = "https://www.google.com/";
    internal const int MaxTabs = 8;
    internal static bool Allowed(string? s) => Program.SecureUrl(s, out var u)
        && !u!.Host.Equals("ceydavatansever-sudo.github.io", StringComparison.OrdinalIgnoreCase);
    internal static string? Resolve(string? input)
    {
        var s = input?.Trim() ?? "";
        if(s.Length==0 || s.Length>2048 || s.Any(char.IsControl)) return null;
        if(s.Contains("://")) return Allowed(s) ? s : null;
        if(s.StartsWith("javascript:",StringComparison.OrdinalIgnoreCase) ||
           s.StartsWith("data:",StringComparison.OrdinalIgnoreCase) ||
           s.StartsWith("file:",StringComparison.OrdinalIgnoreCase) ||
           s.StartsWith("intent:",StringComparison.OrdinalIgnoreCase) ||
           s.StartsWith("about:",StringComparison.OrdinalIgnoreCase) || s.StartsWith("//")) return null;
        if(!s.Any(char.IsWhiteSpace) && s.Contains('.') && Uri.TryCreate("https://"+s, UriKind.Absolute,out var uri))
            return Allowed(uri.AbsoluteUri) ? uri.AbsoluteUri : null;
        return "https://www.google.com/search?q="+Uri.EscapeDataString(s);
    }
    internal static bool SelfTest() => Allowed(Start) && Resolve("example.com")=="https://example.com/"
       && Resolve("aile takvimi")=="https://www.google.com/search?q=aile%20takvimi"
       && Resolve("http://example.com")==null && Resolve("file:///C:/x")==null
       && Resolve("javascript:alert(1)")==null && !Allowed(Program.Page)
       && Resolve("https://google.com@evil.invalid/")==null;
    private readonly TabControl tabs = new(){Dock=DockStyle.Fill};
    private readonly TextBox address = new(){Dock=DockStyle.Fill,Font=new Font("Segoe UI",11)};
    private readonly Label state = new(){Dock=DockStyle.Bottom,Height=26,Padding=new Padding(8,4,0,0),ForeColor=Color.FromArgb(56,88,84)};
    private readonly Button back = new(){Text="‹",AccessibleName="Geri",Width=40};
    private readonly Button forward = new(){Text="›",AccessibleName="İleri",Width=40};
    private readonly Button reload = new(){Text="⟳",AccessibleName="Yenile",Width=40};
    private readonly Button add = new(){Text="+",AccessibleName="Yeni sekme",Width=40};
    private readonly Button closeTab = new(){Text="×",AccessibleName="Sekmeyi kapat",Width=40};
    private readonly Dictionary<TabPage,WebView2> views = new();
    private CoreWebView2Environment? environment;
    private bool opening;
    private WebView2? Current => tabs.SelectedTab is { } t && views.TryGetValue(t,out var v)?v:null;
    internal BrowserWindow()
    {
        Text="Ailem Browser"; ClientSize=new Size(1100,760); MinimumSize=new Size(590,420);
        StartPosition=FormStartPosition.CenterParent;BackColor=Color.FromArgb(228,240,236);
        var bar=new TableLayoutPanel{Dock=DockStyle.Top,Height=52,ColumnCount=8,RowCount=1,Padding=new Padding(8)};
        foreach(var width in new[]{40,40,40})bar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,width));
        bar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        foreach(var width in new[]{68,40,40,104})bar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,width));
        var go=new Button{Text="Git",AccessibleName="Web adresini aç",Dock=DockStyle.Fill};
        var home=new Button{Text="Ailem'e dön",Dock=DockStyle.Fill};
        bar.Controls.Add(back,0,0);bar.Controls.Add(forward,1,0);bar.Controls.Add(reload,2,0);bar.Controls.Add(address,3,0);
        bar.Controls.Add(go,4,0);bar.Controls.Add(add,5,0);bar.Controls.Add(closeTab,6,0);bar.Controls.Add(home,7,0);
        Controls.Add(tabs);Controls.Add(state);Controls.Add(bar);
        address.PlaceholderText="Adres veya arama yaz";
        address.KeyDown+=(_,e)=>{if(e.KeyCode==Keys.Enter){e.SuppressKeyPress=true;NavigateInput();}};
        go.Click+=(_,_)=>NavigateInput();home.Click+=(_,_)=>Close();
        back.Click+=(_,_)=>{if(Current?.CoreWebView2?.CanGoBack==true)Current.CoreWebView2.GoBack();};
        forward.Click+=(_,_)=>{if(Current?.CoreWebView2?.CanGoForward==true)Current.CoreWebView2.GoForward();};
        reload.Click+=(_,_)=>Current?.CoreWebView2?.Reload();
        tabs.SelectedIndexChanged+=(_,_)=>RefreshChrome();
        add.Click+=async (_,_)=>await NewTab(Start);
        closeTab.Click+=async (_,_)=>{if(tabs.SelectedTab is not { } page)return; if(views.Remove(page,out var v))v.Dispose();tabs.TabPages.Remove(page);page.Dispose();if(tabs.TabCount==0)await NewTab(Start);RefreshChrome();};
        Shown+=async (_,_)=>await NewTab(Start);FormClosed+=(_,_)=>{foreach(var v in views.Values)v.Dispose();views.Clear();};
    }
    private void NavigateInput(){var url=Resolve(address.Text);if(url==null){state.Text="Yalnızca güvenli HTTPS adresleri veya arama sözcükleri.";return;}Current?.CoreWebView2?.Navigate(url);}
    private void RefreshChrome()
    {
        var v=Current;var c=v?.CoreWebView2;address.Text=c?.Source??"";back.Enabled=c?.CanGoBack==true;forward.Enabled=c?.CanGoForward==true;reload.Enabled=c!=null;closeTab.Enabled=tabs.TabCount>0;add.Enabled=!opening&&tabs.TabCount<MaxTabs;
    }
    private async Task NewTab(string url)
    {
        if(opening||tabs.TabCount>=MaxTabs||!Allowed(url)||IsDisposed)return;
        opening=true;RefreshChrome();
        var page=new TabPage("Yeni sekme");var v=new WebView2{Dock=DockStyle.Fill};views[page]=v;page.Controls.Add(v);tabs.TabPages.Add(page);tabs.SelectedTab=page;
        try
        {
            var folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Ailem","BrowserWebView");
            environment??=await CoreWebView2Environment.CreateAsync(userDataFolder:folder);
            if(IsDisposed||v.IsDisposed)return;
            await v.EnsureCoreWebView2Async(environment);if(IsDisposed||v.IsDisposed)return;
            var c=v.CoreWebView2;c.Settings.AreHostObjectsAllowed=false;c.Settings.IsWebMessageEnabled=false;c.Settings.AreDevToolsEnabled=false;
            c.Settings.IsPasswordAutosaveEnabled=false;c.Settings.IsGeneralAutofillEnabled=false;
            c.NavigationStarting+=(_,e)=>{if(!Allowed(e.Uri)){e.Cancel=true;state.Text="Bu adres güvenlik nedeniyle açılmadı."; }else if(Current==v){address.Text=e.Uri;state.Text="Yükleniyor…";}};
            c.FrameNavigationStarting+=(_,e)=>{if(!Allowed(e.Uri)&&e.Uri!="about:blank")e.Cancel=true;};
            c.SourceChanged+=(_,_)=>{if(Current==v)RefreshChrome();};
            c.HistoryChanged+=(_,_)=>{if(Current==v)RefreshChrome();};
            c.DocumentTitleChanged+=(_,_)=>{var title=c.DocumentTitle??"";page.Text=title.Length>25?title[..25]+"…":title.Length>0?title:"Yeni sekme";};
            c.NavigationCompleted+=(_,e)=>{if(Current==v){RefreshChrome();state.Text=e.IsSuccess?"Sayfa hazır":"Sayfa açılamadı. Adresi veya bağlantıyı kontrol et."; }};
            c.NewWindowRequested+=(_,e)=>{e.Handled=true;if(e.IsUserInitiated&&Allowed(e.Uri))_ = NewTab(e.Uri);};
            c.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;
            c.ServerCertificateErrorDetected+=(_,e)=>e.Action=CoreWebView2ServerCertificateErrorAction.Cancel;
            c.DownloadStarting+=(_,e)=>{
                var def=e.GetDeferral();BeginInvoke((Action)(()=>{
                    try{using var save=new SaveFileDialog{Title="Ailem Browser — Dosya kaydet",FileName=Path.GetFileName(e.ResultFilePath),Filter="Tüm dosyalar|*.*",OverwritePrompt=true};
                    if(Allowed(e.DownloadOperation.Uri)&&save.ShowDialog(this)==DialogResult.OK){e.ResultFilePath=save.FileName;e.Handled=true;}else e.Cancel=true;}
                    catch{e.Cancel=true;}finally{def.Complete();}
                }));
            };
            c.Navigate(url);
        }
        catch{if(!IsDisposed)state.Text="Tarayıcı başlatılamadı. WebView2 çalışma ortamını kontrol et.";}
        finally{opening=false;if(!IsDisposed)RefreshChrome();}
    }
}
