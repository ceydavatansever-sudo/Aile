import UIKit
import WebKit
import Security
import LocalAuthentication

private let host = "ceydavatansever-sudo.github.io"
private let appPath = "/Aile/Ailem_8_3.html"
private let appURL = URL(string: "https://" + host + appPath)!
private let maxExport = 16 * 1024 * 1024

private func isTrustedPage(_ u: URL?) -> Bool {
    guard let u = u else { return false }
    return u.scheme == "https" && u.host?.lowercased() == host && (u.port == nil || u.port == 443) && u.user == nil && u.password == nil && u.path == appPath
}
private func isMiniURL(_ u: URL?) -> Bool {
    guard let u=u else{return false}
    return u.scheme=="https" && u.host?.lowercased()=="chatgpt.com" && (u.port==nil||u.port==443) &&
       u.user==nil && u.password==nil && (u.path.isEmpty||u.path=="/") && u.fragment=="ailem-mini"
}
private func isChatURL(_ u: URL?) -> Bool {
    guard let u=u else{return false}
    return u.scheme=="https" && (u.port==nil||u.port==443) && u.user==nil && u.password==nil &&
        ["chatgpt.com","auth.openai.com","auth0.openai.com"].contains(u.host?.lowercased() ?? "")
}
// A separate browsing view: no Ailem scripts, native credential access or export bridge.
private final class ChatMiniController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private var mini:WKWebView!
    override func viewDidLoad(){
        super.viewDidLoad();view.backgroundColor = .systemBackground
        let cfg=WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        cfg.preferences.javaScriptCanOpenWindowsAutomatically=false
        mini=WKWebView(frame:.zero,configuration:cfg);mini.navigationDelegate=self;mini.uiDelegate=self
        let close=UIButton(type:.system);close.setTitle("Kapat",for:.normal);close.addTarget(self,action:#selector(closeMini),for:.touchUpInside)
        let browser=UIButton(type:.system);browser.setTitle("Tarayıcıda aç",for:.normal);browser.addTarget(self,action:#selector(openBrowser),for:.touchUpInside)
        let title=UILabel();title.text="ChatGPT";title.font = .preferredFont(forTextStyle:.headline)
        let bar=UIStackView(arrangedSubviews:[title,UIView(),browser,close]);bar.axis = .horizontal;bar.alignment = .center;bar.spacing=12
        bar.translatesAutoresizingMaskIntoConstraints=false;mini.translatesAutoresizingMaskIntoConstraints=false
        view.addSubview(bar);view.addSubview(mini)
        NSLayoutConstraint.activate([bar.topAnchor.constraint(equalTo:view.safeAreaLayoutGuide.topAnchor,constant:6),bar.leadingAnchor.constraint(equalTo:view.safeAreaLayoutGuide.leadingAnchor,constant:12),bar.trailingAnchor.constraint(equalTo:view.safeAreaLayoutGuide.trailingAnchor,constant:-12),bar.heightAnchor.constraint(equalToConstant:44),
           mini.topAnchor.constraint(equalTo:bar.bottomAnchor),mini.leadingAnchor.constraint(equalTo:view.safeAreaLayoutGuide.leadingAnchor),mini.trailingAnchor.constraint(equalTo:view.safeAreaLayoutGuide.trailingAnchor),mini.bottomAnchor.constraint(equalTo:view.safeAreaLayoutGuide.bottomAnchor)])
        mini.load(URLRequest(url:URL(string:"https://chatgpt.com/")!))
    }
    @objc private func closeMini(){mini.stopLoading();dismiss(animated:true)}
    @objc private func openBrowser(){UIApplication.shared.open(URL(string:"https://chatgpt.com/")!)}
    func webView(_ webView: WKWebView,decidePolicyFor action: WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        if action.targetFrame?.isMainFrame == false{decisionHandler(.allow);return}
        let u=action.request.url
        if isChatURL(u){if action.targetFrame==nil{webView.load(action.request);decisionHandler(.cancel)}else{decisionHandler(.allow)};return}
        if action.navigationType == .linkActivated,let u=u,u.scheme=="https",u.user==nil,u.password==nil{UIApplication.shared.open(u)}
        decisionHandler(.cancel)
    }
    func webView(_ webView:WKWebView,requestMediaCapturePermissionFor origin:WKSecurityOrigin,initiatedByFrame frame:WKFrameInfo,type:WKMediaCaptureType,decisionHandler:@escaping(WKPermissionDecision)->Void){decisionHandler(.deny)}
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
    private func openMini(){
        guard presentedViewController==nil else{return}
        let vc=ChatMiniController();vc.modalPresentationStyle = .pageSheet
        if let sheet=vc.sheetPresentationController {sheet.detents=[.medium(),.large()];sheet.prefersGrabberVisible=true}
        present(vc,animated:true)
    }
    private var transferID: String?
    private var transfer = Data()
    private var transferLength = 0
    private var transferReceived = 0
    private var exportName = ""
    private var passwordBusy = false
    private let passwordService = "tr.ailem.mobile.family-password.v1"
    private let passwordAccount = "family"
    private let findLogin = """
        if(window.top!==window||location.origin!=='https://ceydavatansever-sudo.github.io'||
          location.pathname!=='/Aile/Ailem_8_3.html')return false;
        const p=document.querySelector('form.login input[autocomplete="current-password"][placeholder="Aile şifreni yaz"]');
        if(!p||!p.form||p.form.querySelector('h2')?.textContent!=='Aile şifresini gir')return false;
        """
    private func loginCheck(_ action: String) -> String { "(()=>{" + findLogin + action + "})()" }
    private func requireLogin(_ action: @escaping () -> Void) {
        guard isTrustedPage(web.url) else {notify("Önce aile giriş ekranını aç.");return}
        web.evaluateJavaScript(loginCheck("return true;")) { [weak self] result,error in
            guard let self = self else {return}
            if error == nil, result as? Bool == true, isTrustedPage(self.web.url) {action()}
            else {self.notify("Önce aile şifresi ekranını aç.")}
        }
    }
    private func fillPassword(_ value: String) {
        guard isTrustedPage(web.url), let encoded = try? JSONSerialization.data(withJSONObject:[value]),
              let json = String(data:encoded,encoding:.utf8) else {return}
        web.evaluateJavaScript(loginCheck("p.value=(" + json + ")[0];p.dispatchEvent(new Event('input',{bubbles:true}));return true;")) { [weak self] result,error in
            if error != nil || result as? Bool != true {self?.notify("Aile giriş ekranını açıp tekrar dene.")}
        }
    }
    private func passwordQuery() -> [String:Any] {
        [kSecClass as String:kSecClassGenericPassword,
         kSecAttrService as String:passwordService,
         kSecAttrAccount as String:passwordAccount,
         kSecAttrSynchronizable as String:false]
    }
    @objc private func passwordMenu(_ sender: UIButton) {
        guard !passwordBusy,presentedViewController == nil else {return}
        let menu=UIAlertController(title:"Şifreler",message:nil,preferredStyle:.actionSheet)
        menu.addAction(UIAlertAction(title:"Kayıtlı şifreyi doldur",style:.default){[weak self] _ in
            self?.requireLogin{[weak self] in self?.loadPassword()}
        })
        menu.addAction(UIAlertAction(title:"Şifreyi kaydet ve doldur",style:.default){[weak self] _ in
            self?.requireLogin{[weak self] in self?.askPassword()}
        })
        menu.addAction(UIAlertAction(title:"Kaydedilen şifreyi unut",style:.destructive){[weak self] _ in
            DispatchQueue.main.asyncAfter(deadline:.now()+0.4){[weak self] in self?.confirmForgetPassword()}
        })
        menu.addAction(UIAlertAction(title:"Kapat",style:.cancel))
        menu.popoverPresentationController?.sourceView=sender
        menu.popoverPresentationController?.sourceRect=sender.bounds
        present(menu,animated:true)
    }
    private func askPassword() {
        guard presentedViewController == nil,!passwordBusy else {return}
        let dialog=UIAlertController(title:"Bu cihazda şifreyi hatırla",
            message:"Yalnızca kendi cihazında kaydet. Şifre, bu cihazın kilidiyle korunur; iCloud’a gönderilmez.",preferredStyle:.alert)
        dialog.addTextField {field in
            field.placeholder="Ortak aile şifresi"
            field.isSecureTextEntry=true
            field.autocorrectionType = .no
            field.autocapitalizationType = .none
            field.textContentType = .password
        }
        dialog.addAction(UIAlertAction(title:"İptal",style:.cancel))
        dialog.addAction(UIAlertAction(title:"Kaydet ve doldur",style:.default){[weak self,weak dialog] _ in
            guard let self=self,let field=dialog?.textFields?.first,let value=field.text,
                  !value.isEmpty,value.utf16.count<=128 else {self?.notify("Geçerli bir aile şifresi yaz.");return}
            field.text=nil
            self.savePassword(value)
        })
        present(dialog,animated:true)
    }
    private func savePassword(_ value: String) {
        guard !passwordBusy,isTrustedPage(web.url) else {return}
        let context=LAContext()
        var authError: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication,error:&authError),
              let control=SecAccessControlCreateWithFlags(nil,kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,.userPresence,nil) else {
            notify("Önce cihazına ekran kilidi ekle.");return
        }
        passwordBusy=true
        let base=passwordQuery()
        context.evaluatePolicy(.deviceOwnerAuthentication,localizedReason:"Ailem şifresini bu cihazda güvenle kaydet.") { [weak self] success,_ in
            var status: OSStatus = errSecAuthFailed
            if success {
                var query=base
                query[kSecUseAuthenticationContext as String]=context
                let data=Data(value.utf8)
                status=SecItemUpdate(query as CFDictionary,[kSecValueData as String:data] as CFDictionary)
                if status==errSecItemNotFound {
                    var add=base
                    add[kSecUseAuthenticationContext as String]=context
                    add[kSecAttrAccessControl as String]=control
                    add[kSecValueData as String]=data
                    status=SecItemAdd(add as CFDictionary,nil)
                }
            }
            DispatchQueue.main.async {
                guard let self=self else {return};self.passwordBusy=false
                if status==errSecSuccess {self.fillPassword(value);self.notify("Şifre bu cihazda kaydedildi.")}
                else if success {self.notify("Şifre kaydedilemedi. Cihaz kilidini kontrol et.")}
            }
        }
    }
    private func loadPassword() {
        guard !passwordBusy,isTrustedPage(web.url) else {return}
        passwordBusy=true
        var query=passwordQuery()
        query[kSecReturnData as String]=true
        query[kSecMatchLimit as String]=kSecMatchLimitOne
        query[kSecUseOperationPrompt as String]="Kayıtlı Ailem şifresini doldurmak için cihaz kilidini doğrula."
        query[kSecUseAuthenticationContext as String]=LAContext()
        DispatchQueue.global(qos:.userInitiated).async { [weak self] in
            var item: CFTypeRef?
            let status=SecItemCopyMatching(query as CFDictionary,&item)
            let value=(item as? Data).flatMap{String(data:$0,encoding:.utf8)}
            DispatchQueue.main.async {
                guard let self=self else {return};self.passwordBusy=false
                if status==errSecSuccess,let value=value {self.fillPassword(value)}
                else if status==errSecItemNotFound {self.notify("Henüz şifre kaydedilmedi.")}
                else if status != errSecUserCanceled {self.notify("Şifre doldurulamadı. Cihaz kilidini kontrol et.")}
            }
        }
    }
    private func confirmForgetPassword() {
        guard !passwordBusy,presentedViewController == nil else {return}
        let dialog=UIAlertController(title:"Şifre unutulsun mu?",message:"Yalnızca kayıtlı şifre silinir. Aile kasası ve mesajlar silinmez.",preferredStyle:.alert)
        dialog.addAction(UIAlertAction(title:"İptal",style:.cancel))
        dialog.addAction(UIAlertAction(title:"Unut",style:.destructive){[weak self] _ in
            guard let self=self else {return}
            let status=SecItemDelete(self.passwordQuery() as CFDictionary)
            self.notify(status==errSecSuccess || status==errSecItemNotFound ? "Kaydedilen şifre unutuldu." : "Şifre silinemedi. Tekrar dene.")
        })
        present(dialog,animated:true)
    }
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor.systemBackground
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = false
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = .all
        let content = cfg.userContentController
        content.addUserScript(WKUserScript(source:"if(window.top===window&&location.origin==='https://ceydavatansever-sudo.github.io'&&location.pathname==='/Aile/Ailem_8_3.html')window.__ailemNative={platform:'ios',version:'8.3.0'};",injectionTime:.atDocumentStart,forMainFrameOnly:true))
        content.add(WeakHandler(self), name: "ailemSave")
        if let scriptURL = Bundle.main.url(forResource: "download", withExtension: "js"), let source = try? String(contentsOf: scriptURL, encoding: .utf8) {
            content.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        web = WKWebView(frame: .zero, configuration: cfg)
        web.navigationDelegate = self;web.uiDelegate = self;web.allowsBackForwardNavigationGestures = true
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        let passwords=UIButton(type:.system)
        passwords.setTitle("Şifreler",for:.normal)
        passwords.titleLabel?.font = .preferredFont(forTextStyle:.body)
        passwords.addTarget(self,action:#selector(passwordMenu(_:)),for:.touchUpInside)
        passwords.translatesAutoresizingMaskIntoConstraints=false
        view.addSubview(passwords)
        NSLayoutConstraint.activate([
            passwords.topAnchor.constraint(equalTo:view.safeAreaLayoutGuide.topAnchor),
            passwords.trailingAnchor.constraint(equalTo:view.safeAreaLayoutGuide.trailingAnchor,constant:-16),
            passwords.heightAnchor.constraint(equalToConstant:44),
            web.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
            web.topAnchor.constraint(equalTo: passwords.bottomAnchor),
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
            if isTrustedPage(url) {webView.load(navigationAction.request)} else if isMiniURL(url) {openMini()} else if navigationAction.navigationType == .linkActivated {openExternal(url)}
            decisionHandler(.cancel);return
        }
        if navigationAction.targetFrame?.isMainFrame == true && isTrustedPage(url) {decisionHandler(.allow);return}
        if navigationAction.targetFrame?.isMainFrame == true && navigationAction.navigationType == .linkActivated {if isMiniURL(url){openMini()}else{openExternal(url)}}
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
        guard frame.isMainFrame, origin.protocol == "https", origin.host.lowercased() == host, origin.port == 0 || origin.port == 443, isTrustedPage(webView.url), (type == .microphone || type == .camera || type == .cameraAndMicrophone) else {decisionHandler(.deny);return}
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
