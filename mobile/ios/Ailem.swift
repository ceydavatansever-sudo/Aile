import UIKit
import WebKit

private let host = "ceydavatansever-sudo.github.io"
private let appPath = "/Aile/Ailem_8_1.html"
private let appURL = URL(string: "https://" + host + appPath)!
private let maxExport = 16 * 1024 * 1024

private func isTrustedPage(_ u: URL?) -> Bool {
    guard let u = u else { return false }
    return u.scheme == "https" && u.host?.lowercased() == host && (u.port == nil || u.port == 443) && u.user == nil && u.password == nil && u.path == appPath
}
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var receiver: WKScriptMessageHandler?
    init(_ receiver: WKScriptMessageHandler) { self.receiver = receiver }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        receiver?.userContentController(userContentController, didReceive: message)
    }
}
@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let w = UIWindow(frame: UIScreen.main.bounds);w.rootViewController = AilemViewController();w.makeKeyAndVisible();window = w;return true
    }
}

final class AilemViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, UIDocumentPickerDelegate {
    private var web: WKWebView!
    private let errorOverlay = UIStackView()
    private var tempExport: URL?
    private var transferID: String?
    private var transfer = Data()
    private var transferLength = 0
    private var transferReceived = 0
    private var exportName = ""
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor.systemBackground
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = false
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = .all
        let content = cfg.userContentController
        content.add(WeakHandler(self), name: "ailemSave")
        if let scriptURL = Bundle.main.url(forResource: "download", withExtension: "js"), let source = try? String(contentsOf: scriptURL, encoding: .utf8) {
            content.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        web = WKWebView(frame: .zero, configuration: cfg)
        web.navigationDelegate = self;web.uiDelegate = self;web.allowsBackForwardNavigationGestures = true
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
            web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            web.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor)
        ])
        errorOverlay.axis = .vertical;errorOverlay.alignment = .center;errorOverlay.spacing = 16;errorOverlay.translatesAutoresizingMaskIntoConstraints = false
        errorOverlay.backgroundColor = .systemBackground;errorOverlay.isHidden = true
        let title = UILabel();title.text = "Ailem’e bağlanılamadı";title.font = .preferredFont(forTextStyle: .title2);title.textAlignment = .center
        let desc = UILabel();desc.text = "İnternet bağlantını kontrol edip tekrar dene.";desc.numberOfLines = 0;desc.textAlignment = .center
        let retry = UIButton(type: .system);retry.setTitle("Tekrar dene", for: .normal);retry.addTarget(self, action: #selector(retryConnection), for: .touchUpInside)
        [title,desc,retry].forEach {errorOverlay.addArrangedSubview($0)}
        view.addSubview(errorOverlay)
        NSLayoutConstraint.activate([errorOverlay.centerXAnchor.constraint(equalTo: view.centerXAnchor),errorOverlay.centerYAnchor.constraint(equalTo: view.centerYAnchor),errorOverlay.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor,constant: 24),errorOverlay.trailingAnchor.constraint(lessThanOrEqualTo: view.trailingAnchor,constant: -24)])
        web.load(URLRequest(url: appURL))
    }
    @objc private func retryConnection(){errorOverlay.isHidden=true;web.isHidden=false;web.load(URLRequest(url: appURL))}
    private func showError(){errorOverlay.isHidden=false;web.isHidden=true}
    private func openExternal(_ u: URL?) {
        guard let u = u, u.scheme == "https", u.host != nil, u.user == nil, u.password == nil else { return }
        UIApplication.shared.open(u)
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = navigationAction.request.url
        if navigationAction.targetFrame == nil {
            if isTrustedPage(url) {webView.load(navigationAction.request)} else if navigationAction.navigationType == .linkActivated {openExternal(url)}
            decisionHandler(.cancel);return
        }
        if navigationAction.targetFrame?.isMainFrame == true && isTrustedPage(url) {decisionHandler(.allow);return}
        if navigationAction.targetFrame?.isMainFrame == true && navigationAction.navigationType == .linkActivated {openExternal(url)}
        decisionHandler(.cancel)
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if navigationResponse.isForMainFrame, let code = (navigationResponse.response as? HTTPURLResponse)?.statusCode, code >= 400 {showError();decisionHandler(.cancel);return}
        decisionHandler(.allow)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled {showError()}
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled {showError()}
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView){showError()}
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        guard frame.isMainFrame, origin.protocol == "https", origin.host.lowercased() == host, origin.port == 0 || origin.port == 443, isTrustedPage(webView.url), type == .microphone else {decisionHandler(.deny);return}
        decisionHandler(.prompt)
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard frame.isMainFrame, isTrustedPage(webView.url), presentedViewController == nil else {completionHandler();return}
        let a=UIAlertController(title:"Ailem",message:message,preferredStyle:.alert)
        a.addAction(UIAlertAction(title:"Tamam",style:.default){_ in completionHandler()});present(a,animated:true)
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.isMainFrame,isTrustedPage(webView.url),presentedViewController == nil else {completionHandler(false);return}
        let a=UIAlertController(title:"Ailem",message:message,preferredStyle:.alert)
        a.addAction(UIAlertAction(title:"İptal",style:.cancel){_ in completionHandler(false)})
        a.addAction(UIAlertAction(title:"Tamam",style:.default){_ in completionHandler(true)});present(a,animated:true)
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        guard frame.isMainFrame,isTrustedPage(webView.url),presentedViewController == nil else {completionHandler(nil);return}
        let a=UIAlertController(title:"Ailem",message:prompt,preferredStyle:.alert)
        a.addTextField{$0.text=defaultText}
        a.addAction(UIAlertAction(title:"İptal",style:.cancel){_ in completionHandler(nil)})
        a.addAction(UIAlertAction(title:"Tamam",style:.default){_ in completionHandler(a.textFields?.first?.text)})
        present(a,animated:true)
    }
    private func notify(_ message: String){
        guard presentedViewController == nil else {return}
        let a=UIAlertController(title:"Ailem",message:message,preferredStyle:.alert);a.addAction(UIAlertAction(title:"Tamam",style:.default));present(a,animated:true)
    }
    private func clearTransfer(){transferID=nil;transfer=Data();transferLength=0;transferReceived=0}
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name=="ailemSave",message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.protocol=="https",message.frameInfo.securityOrigin.host.lowercased()==host,
              isTrustedPage(web.url),let raw=message.body as? String,raw.utf8.count<=90000,
              let json=try? JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String:Any],
              let kind=json["kind"] as? String,let id=json["id"] as? String,id.count<=100,!id.isEmpty else {return}
        switch kind {
        case "start":
            guard transferID==nil,tempExport==nil,presentedViewController==nil,
                  let length=json["length"] as? Int,length>0,length<=((maxExport+2)/3)*4,
                  let mime=json["mime"] as? String,
                  mime.range(of:"^(application/json|application/octet-stream|image/[a-z0-9.+-]+|audio/[a-z0-9.+-]+|video/[a-z0-9.+-]+)$",options:[.regularExpression,.caseInsensitive]) != nil else {return}
            let original=(json["name"] as? String) ?? "Ailem-dosya"
            let safe=original.components(separatedBy: CharacterSet(charactersIn:"/\\:*?\"<>|").union(.controlCharacters)).joined(separator:"_")
            exportName=String(safe.prefix(100)).trimmingCharacters(in:.whitespacesAndNewlines)
            if exportName.isEmpty || exportName=="." || exportName==".." {exportName="Ailem-dosya"}
            transferID=id;transferLength=length;transferReceived=0;transfer=Data()
        case "part":
            guard transferID==id,let b64=json["base64"] as? String,b64.utf8.count<=65536,let data=Data(base64Encoded:b64) else {return}
            transferReceived+=b64.utf8.count
            if transferReceived>transferLength || transfer.count+data.count>maxExport {clearTransfer();notify("Dosya sınırı aşıldı.");return}
            transfer.append(data)
        case "end":
            guard transferID==id,transferReceived==transferLength, presentedViewController==nil else {clearTransfer();return}
            let dir=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
            let destination=dir.appendingPathComponent(exportName)
            do {
                try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
                try transfer.write(to:destination,options:[.atomic,.completeFileProtection]);clearTransfer();tempExport=destination
                let picker=UIDocumentPickerViewController(forExporting:[destination],asCopy:true);picker.delegate=self;present(picker,animated:true)
            } catch {clearTransfer();try? FileManager.default.removeItem(at:dir);notify("Dosya kaydedilemedi.")}
        default: break
        }
    }
    private func cleanupExport(){if let u=tempExport {try? FileManager.default.removeItem(at:u.deletingLastPathComponent())};tempExport=nil}
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]){cleanupExport()}
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController){cleanupExport()}
}
