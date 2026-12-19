import AppKit
import WebKit

private let host = "ceydavatansever-sudo.github.io"
private let origin = "https://" + host
private let appPath = "/Aile/Ailem_8_1.html"
private let appURL = URL(string: origin + appPath)!
private func trusted(_ url: URL?) -> Bool {
    guard let url = url else { return false }
    return url.scheme == "https" && url.host?.lowercased() == host && (url.port == nil || url.port == 443) &&
        url.user == nil && url.password == nil && url.path == appPath
}
private func secureExternal(_ url: URL?) -> Bool {
    guard let url = url else { return false }
    return url.scheme == "https" && url.host != nil && url.user == nil && url.password == nil
}
private func safeDownload(_ url: URL?) -> Bool {
    guard let value = url?.absoluteString else { return false }
    return value.hasPrefix("blob:" + origin + "/") || ["data:application/json","data:application/octet-stream","data:image/","data:audio/","data:video/"].contains { value.lowercased().hasPrefix($0) }
}
@main
struct Ailem {
    static func main() {
        if CommandLine.arguments.contains("--self-test") {
            let ok = trusted(appURL) && trusted(URL(string: origin+appPath+"?v=1")) &&
                !trusted(URL(string:"http://"+host+appPath)) && !trusted(URL(string:"https://"+host+".evil.invalid"+appPath)) &&
                !trusted(URL(string:"https://fake@"+host+appPath)) && !trusted(URL(string:origin+"/Aile/Ailem_9_0.html")) &&
                !trusted(URL(string:"https://"+host+":444"+appPath)) && safeDownload(URL(string:"blob:"+origin+"/test")) &&
                !safeDownload(URL(string:"blob:https://evil.invalid/test"))
            exit(ok ? 0 : 1)
        }
        let app = NSApplication.shared
        let delegate = DesktopDelegate()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        app.run()
    }
}

final class DesktopDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private var failureLabel: NSTextField!
    private var failure: NSStackView!
    private var downloads: [WKDownload: Bool] = [:]

    func applicationDidFinishLaunching(_ notification: Notification) {
        createMenus()
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = false
        cfg.mediaTypesRequiringUserActionForPlayback = .all
        web = WKWebView(frame:.zero,configuration: cfg)
        web.navigationDelegate=self;web.uiDelegate=self
        web.allowsBackForwardNavigationGestures=true
        window=NSWindow(contentRect:NSRect(x:0,y:0,width:1080,height:760),styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.title="Ailem";window.minSize=NSSize(width:420,height:560);window.center()
        let content=NSView()
        window.contentView=content
        web.translatesAutoresizingMaskIntoConstraints=false
        content.addSubview(web)
        failureLabel=NSTextField(wrappingLabelWithString:"Ailem'e bağlanılamadı.")
        failureLabel.alignment = .center;failureLabel.font=NSFont.systemFont(ofSize:16)
        let retry=NSButton(title:"Tekrar dene",target:self,action:#selector(reload))
        failure=NSStackView(views:[failureLabel,retry])
        failure.orientation = .vertical;failure.alignment = .centerX;failure.spacing=16
        failure.translatesAutoresizingMaskIntoConstraints=false;failure.isHidden=true
        content.addSubview(failure)
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo:content.topAnchor),web.bottomAnchor.constraint(equalTo:content.bottomAnchor),
            web.leadingAnchor.constraint(equalTo:content.leadingAnchor),web.trailingAnchor.constraint(equalTo:content.trailingAnchor),
            failure.centerXAnchor.constraint(equalTo:content.centerXAnchor),failure.centerYAnchor.constraint(equalTo:content.centerYAnchor),
            failure.leadingAnchor.constraint(greaterThanOrEqualTo:content.leadingAnchor,constant:24),
            failure.trailingAnchor.constraint(lessThanOrEqualTo:content.trailingAnchor,constant:-24)
        ])
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        reload()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool { true }
    private func createMenus() {
        let main=NSMenu()
        let appItem=NSMenuItem(); main.addItem(appItem);let appMenu=NSMenu()
        appItem.submenu=appMenu
        appMenu.addItem(withTitle:"Ailem'i Sonlandır",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        let editItem=NSMenuItem();main.addItem(editItem);let edit=NSMenu(title:"Düzenle");editItem.submenu=edit
        for (title,action,key) in [("Geri Al","undo:","z"),("Kes","cut:","x"),("Kopyala","copy:","c"),("Yapıştır","paste:","v"),("Tümünü Seç","selectAll:","a")] {
            edit.addItem(withTitle:title,action:NSSelectorFromString(action),keyEquivalent:key)
        }
        let viewItem=NSMenuItem();main.addItem(viewItem);let view=NSMenu(title:"Görünüm");viewItem.submenu=view
        let refresh=view.addItem(withTitle:"Yenile",action:#selector(reload),keyEquivalent:"r");refresh.target=self
        NSApp.mainMenu=main
    }
    @objc private func reload(){ failure.isHidden=true;web.isHidden=false;web.load(URLRequest(url:appURL)) }
    private func showError(){ failureLabel.stringValue="Ailem'e bağlanılamadı. İnternet bağlantını kontrol edip tekrar dene.";web.isHidden=true;failure.isHidden=false }
    private func openExternal(_ url:URL?) {if secureExternal(url),let url=url {NSWorkspace.shared.open(url)}}
    private func externalWindowAllowed(_ action:WKNavigationAction)->Bool {
        let u=action.request.url
        // ChatGPT launch is an explicit button in the original Ailem app.
        return action.navigationType == .linkActivated || (u?.scheme=="https" && u?.host=="chatgpt.com" && u?.path=="/")
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void) {
        let url=action.request.url
        if action.shouldPerformDownload && trusted(webView.url) && safeDownload(url) && action.sourceFrame.isMainFrame {
            decisionHandler(.download);return
        }
        if action.targetFrame == nil {
            // A user-initiated new window is handled in the UI delegate, never in this view.
            decisionHandler(.allow);return
        }
        if action.targetFrame?.isMainFrame == true && trusted(url) {decisionHandler(.allow);return}
        if action.targetFrame?.isMainFrame == true && action.navigationType == .linkActivated {openExternal(url)}
        decisionHandler(.cancel)
    }
    func webView(_ webView:WKWebView,createWebViewWith configuration:WKWebViewConfiguration,for action:WKNavigationAction,windowFeatures:WKWindowFeatures)->WKWebView? {
        if trusted(webView.url) && action.sourceFrame.isMainFrame {
            if trusted(action.request.url) {webView.load(action.request)}
            else if externalWindowAllowed(action){openExternal(action.request.url)}
        }
        return nil
    }
    func webView(_ webView:WKWebView,decidePolicyFor response:WKNavigationResponse,decisionHandler:@escaping(WKNavigationResponsePolicy)->Void) {
        if !response.isForMainFrame {decisionHandler(.cancel);return}
        if let r=response.response as? HTTPURLResponse,r.statusCode>=400 {showError();decisionHandler(.cancel);return}
        decisionHandler(trusted(response.response.url) ? .allow : .cancel)
    }
    func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){if (error as NSError).code != NSURLErrorCancelled {showError()}}
    func webView(_ webView:WKWebView,didFail navigation:WKNavigation!,withError error:Error){if (error as NSError).code != NSURLErrorCancelled {showError()}}
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView){showError()}
    func webView(_ webView:WKWebView,requestMediaCapturePermissionFor o:WKSecurityOrigin,initiatedByFrame frame:WKFrameInfo,type:WKMediaCaptureType,decisionHandler:@escaping(WKPermissionDecision)->Void) {
        guard frame.isMainFrame, trusted(webView.url),o.protocol=="https",o.host.lowercased()==host,o.port==0 || o.port==443,type == .microphone else {decisionHandler(.deny);return}
        decisionHandler(.prompt)
    }
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping([URL]?)->Void) {
        guard frame.isMainFrame,trusted(webView.url) else {completionHandler(nil);return}
        let open=NSOpenPanel();open.canChooseFiles=true;open.canChooseDirectories=false;open.allowsMultipleSelection=parameters.allowsMultipleSelection
        open.beginSheetModal(for:window){r in completionHandler(r == .OK ? open.urls : nil)}
    }
    private func alert(_ message:String)->NSAlert {let a=NSAlert();a.messageText="Ailem";a.informativeText=message;return a}
    func webView(_ webView:WKWebView,runJavaScriptAlertPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping()->Void){
        guard frame.isMainFrame,trusted(webView.url) else {completionHandler();return}
        let a=alert(message);a.addButton(withTitle:"Tamam");a.beginSheetModal(for:window){_ in completionHandler()}
    }
    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void){
        guard frame.isMainFrame,trusted(webView.url) else {completionHandler(false);return}
        let a=alert(message);a.addButton(withTitle:"Tamam");a.addButton(withTitle:"İptal");a.beginSheetModal(for:window){r in completionHandler(r == .alertFirstButtonReturn)}
    }
    func webView(_ webView:WKWebView,runJavaScriptTextInputPanelWithPrompt prompt:String,defaultText:String?,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(String?)->Void){
        guard frame.isMainFrame,trusted(webView.url) else {completionHandler(nil);return}
        let a=alert(prompt);let field=NSTextField(frame:NSRect(x:0,y:0,width:280,height:24));field.stringValue=defaultText ?? "";a.accessoryView=field
        a.addButton(withTitle:"Tamam");a.addButton(withTitle:"İptal");a.beginSheetModal(for:window){r in completionHandler(r == .alertFirstButtonReturn ? field.stringValue : nil)}
    }
    func webView(_ webView:WKWebView,navigationAction:WKNavigationAction,didBecome download:WKDownload) {
        downloads[download]=safeDownload(navigationAction.request.url) && trusted(webView.url)
        download.delegate=self
    }
    func download(_ download:WKDownload,decideDestinationUsing response:URLResponse,suggestedFilename:String,completionHandler:@escaping(URL?)->Void) {
        guard downloads[download]==true else {completionHandler(nil);return}
        let save=NSSavePanel();save.nameFieldStringValue=(suggestedFilename as NSString).lastPathComponent;save.canCreateDirectories=true
        save.beginSheetModal(for:window){r in
            guard r == .OK,let url=save.url else {completionHandler(nil);return}
            // WebKit requires a new path. Never silently delete an existing backup.
            guard !FileManager.default.fileExists(atPath:url.path) else {
                completionHandler(nil);self.alert("Bu dosya zaten var. İndirmeyi yeniden başlatıp farklı bir ad seç.").runModal();return
            }
            completionHandler(url)
        }
    }
    func downloadDidFinish(_ download:WKDownload){downloads.removeValue(forKey:download)}
    func download(_ download:WKDownload,didFailWithError error:Error,resumeData:Data?){downloads.removeValue(forKey:download)}
}
