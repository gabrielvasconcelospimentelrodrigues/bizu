import Foundation

/// Casamento de texto com expressão regular, no formato do Regex do Kotlin (grupos vazios viram "").
struct Match {
    let range: NSRange
    let groups: [String]          // [0] = trecho inteiro
    var first: Int { range.location }
    var last: Int { range.location + range.length - 1 }
    var value: String { groups[0] }
}

final class Rx {
    private let re: NSRegularExpression

    init(_ padrao: String, ignoreCase: Bool = false) {
        // Os padrões são constantes do app: se um estiver errado, é bug de programação e deve aparecer nos testes.
        re = try! NSRegularExpression(pattern: padrao, options: ignoreCase ? [.caseInsensitive] : [])
    }

    func all(_ s: String) -> [Match] {
        let ns = s as NSString
        return re.matches(in: s, range: NSRange(location: 0, length: ns.length)).map { m in
            Match(range: m.range, groups: (0..<m.numberOfRanges).map { i in
                let r = m.range(at: i)
                return r.location == NSNotFound ? "" : ns.substring(with: r)
            })
        }
    }

    func find(_ s: String) -> Match? { all(s).first }
    func has(_ s: String) -> Bool { find(s) != nil }
}

extension String {
    /// Trecho entre posições UTF-16 (as mesmas do NSRange).
    func trecho(_ de: Int, _ ate: Int) -> String {
        let ns = self as NSString
        let a = max(0, min(de, ns.length)), b = max(a, min(ate, ns.length))
        return ns.substring(with: NSRange(location: a, length: b - a))
    }
    var tamanhoUTF16: Int { (self as NSString).length }
}
