import Foundation
import Capacitor
import StoreKit

/// Uygulama içi abonelik (StoreKit 2).
///
/// Site, uygulamanın içinde bu eklentiyi `Abonelik` adıyla çağırır
/// (bkz. components/AppleAbonelik.tsx). Satın alma ve geri yükleme, Apple'ın
/// imzaladığı işlem kaydını (JWS) döndürür; doğrulama ve plan değişimi
/// sunucuda yapılır (app/api/apple/dogrula).
@objc(AbonelikPlugin)
public class AbonelikPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AbonelikPlugin"
    public let jsName = "Abonelik"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "urunler", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "satinAl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "geriYukle", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "yonet", returnType: CAPPluginReturnPromise),
    ]

    private var guncellemeGorevi: Task<Void, Never>?

    override public func load() {
        // Uygulama dışında tamamlanan işlemler (yenileme, onay bekleyen satın
        // alma) burada kapatılır; plan değişimini sunucu bildirimi yapar.
        guncellemeGorevi = Task.detached {
            for await sonuc in Transaction.updates {
                if case .verified(let islem) = sonuc {
                    await islem.finish()
                }
            }
        }
    }

    deinit {
        guncellemeGorevi?.cancel()
    }

    /// Ürünlerin mağaza bilgisi: yerel fiyat ve dönem.
    @objc func urunler(_ call: CAPPluginCall) {
        let kimlikler = call.getArray("kimlikler", String.self) ?? []
        Task {
            do {
                let liste = try await Product.products(for: kimlikler)
                let sonuc: [[String: Any]] = liste.map { urun in
                    var donem = ""
                    if let abonelik = urun.subscription {
                        switch abonelik.subscriptionPeriod.unit {
                        case .month: donem = "ay"
                        case .year: donem = "yil"
                        case .week: donem = "hafta"
                        case .day: donem = "gun"
                        @unknown default: donem = ""
                        }
                    }
                    return [
                        "kimlik": urun.id,
                        "ad": urun.displayName,
                        "fiyat": urun.displayPrice,
                        "donem": donem,
                    ]
                }
                call.resolve(["urunler": sonuc])
            } catch {
                call.reject("Ürünler alınamadı: \(error.localizedDescription)")
            }
        }
    }

    /// Satın alma. `hesap`, sunucudaki kullanıcı kimliğidir (UUID); işlem
    /// bu hesaba bağlanır ve başka hesaba işlenemez.
    @objc func satinAl(_ call: CAPPluginCall) {
        guard let kimlik = call.getString("kimlik") else {
            call.reject("Ürün belirtilmedi.")
            return
        }
        let hesap = call.getString("hesap").flatMap { UUID(uuidString: $0) }
        Task {
            do {
                guard let urun = try await Product.products(for: [kimlik]).first else {
                    call.reject("Ürün bulunamadı.")
                    return
                }
                var secenekler: Set<Product.PurchaseOption> = []
                if let hesap = hesap {
                    secenekler.insert(.appAccountToken(hesap))
                }
                let sonuc = try await urun.purchase(options: secenekler)
                switch sonuc {
                case .success(let dogrulama):
                    switch dogrulama {
                    case .verified(let islem):
                        await islem.finish()
                        call.resolve(["durum": "tamam", "jws": dogrulama.jwsRepresentation])
                    case .unverified(_, let hata):
                        call.reject("Satın alma doğrulanamadı: \(hata.localizedDescription)")
                    }
                case .userCancelled:
                    call.resolve(["durum": "iptal"])
                case .pending:
                    call.resolve(["durum": "bekliyor"])
                @unknown default:
                    call.resolve(["durum": "bilinmiyor"])
                }
            } catch {
                call.reject("Satın alma tamamlanamadı: \(error.localizedDescription)")
            }
        }
    }

    /// Geri yükleme: App Store ile eşitler ve etkin aboneliklerin kayıtlarını döndürür.
    @objc func geriYukle(_ call: CAPPluginCall) {
        Task {
            do {
                try await AppStore.sync()
            } catch {
                // Eşitleme reddedilse de cihazdaki kayıtlar okunabilir.
            }
            var kayitlar: [String] = []
            for await sonuc in Transaction.currentEntitlements {
                if case .verified = sonuc {
                    kayitlar.append(sonuc.jwsRepresentation)
                }
            }
            call.resolve(["jwsler": kayitlar])
        }
    }

    /// Apple'ın abonelik yönetim ekranı (iptal, plan değişimi).
    @objc func yonet(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let sahne = self.bridge?.viewController?.view.window?.windowScene else {
                call.reject("Ekran bulunamadı.")
                return
            }
            do {
                try await AppStore.showManageSubscriptions(in: sahne)
                call.resolve()
            } catch {
                call.reject("Abonelik ekranı açılamadı: \(error.localizedDescription)")
            }
        }
    }
}
