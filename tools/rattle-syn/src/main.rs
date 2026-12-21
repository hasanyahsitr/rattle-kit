//! Syntax only. Do not run Cargo, expand macros, or execute repository code.
mod lower;
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    env, fs,
    path::{Path, PathBuf},
};
use syn::visit::{self, Visit};

#[derive(Default)]
struct Scan {
    file: String,
    rows: Vec<Value>,
    features: BTreeMap<&'static str, usize>,
    issues: Vec<Value>,
    files: usize,
    parsed: Vec<String>,
    lines: usize,
}
impl Scan {
    fn add(&mut self, s: &syn::Signature, kind: &str) {
        self.rows.push(json!({"file":self.file,"line":s.fn_token.span.start().line,"name":s.ident.to_string(),"kind":kind}));
    }
    fn hit(&mut self, k: &'static str) {
        *self.features.entry(k).or_default() += 1
    }
    fn walk(&mut self, root: &Path, path: &Path) -> Result<(), String> {
        let meta = path.symlink_metadata().map_err(|e| e.to_string())?;
        if meta.is_symlink() {
            return Ok(());
        }
        if meta.is_dir() {
            let mut paths = fs::read_dir(path)
                .map_err(|e| e.to_string())?
                .map(|e| e.map(|f| f.path()))
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            paths.sort();
            for p in paths {
                if !matches!(
                    p.file_name().and_then(|s| s.to_str()),
                    Some(".git" | "target" | "node_modules")
                ) {
                    self.walk(root, &p)?;
                }
            }
        } else if meta.is_file() && path.extension().is_some_and(|x| x == "rs") {
            self.file = path
                .strip_prefix(root)
                .unwrap_or(path)
                .to_string_lossy()
                .replace('\\', "/");
            self.files += 1;
            let text = fs::read_to_string(path).map_err(|e| format!("{}: {e}", self.file))?;
            self.lines += text.lines().count();
            match syn::parse_file(&text) {
                Ok(file) => {
                    self.parsed.push(self.file.clone());
                    self.visit_file(&file)
                }
                Err(e) => self.issues.push(
                    json!({"file":self.file,"line":e.span().start().line,"message":e.to_string()}),
                ),
            }
        }
        Ok(())
    }
}
impl<'a> Visit<'a> for Scan {
    fn visit_item_fn(&mut self, f: &'a syn::ItemFn) {
        self.add(&f.sig, "function");
        visit::visit_item_fn(self, f)
    }
    fn visit_impl_item_fn(&mut self, f: &'a syn::ImplItemFn) {
        self.add(&f.sig, "impl");
        visit::visit_impl_item_fn(self, f)
    }
    fn visit_trait_item_fn(&mut self, f: &'a syn::TraitItemFn) {
        self.add(&f.sig, "trait");
        visit::visit_trait_item_fn(self, f)
    }
    fn visit_foreign_item_fn(&mut self, f: &'a syn::ForeignItemFn) {
        self.add(&f.sig, "extern");
        visit::visit_foreign_item_fn(self, f)
    }
    fn visit_local(&mut self, l: &'a syn::Local) {
        self.hit("let");
        visit::visit_local(self, l)
    }
    fn visit_item_const(&mut self, c: &'a syn::ItemConst) {
        self.hit("const");
        visit::visit_item_const(self, c)
    }
    fn visit_impl_item_const(&mut self, c: &'a syn::ImplItemConst) {
        self.hit("const");
        visit::visit_impl_item_const(self, c)
    }
    fn visit_expr(&mut self, e: &'a syn::Expr) {
        use syn::{BinOp, Expr::*};
        match e {
            If(_) => self.hit("if"),
            Match(_) => self.hit("match"),
            Tuple(_) => self.hit("tuple"),
            Binary(b) if matches!(b.op, BinOp::Shl(_) | BinOp::Shr(_)) => self.hit("shift"),
            _ => (),
        }
        visit::visit_expr(self, e)
    }
}

fn run() -> Result<(), String> {
    let args = env::args().skip(1).collect::<Vec<_>>();
    match args.as_slice() {
        [op, path] if op == "scan" => {
            let p = PathBuf::from(path);
            let mut scan = Scan::default();
            let root = if p.is_file() {
                p.parent().unwrap_or(Path::new("."))
            } else {
                &p
            };
            scan.walk(root, &p)?;
            let summary = json!({"files":scan.files,"lines":scan.lines,"declarations":scan.rows.len(),"features":scan.features,"scanIssues":scan.issues.len()});
            println!(
                "{}",
                json!({"summary":summary,"issues":scan.issues,"parsed":scan.parsed,"functions":scan.rows})
            );
            if !scan.issues.is_empty() || scan.files == 0 {
                return Err("Eksik tarama".into());
            }
        }
        [op, path, key] if op == "emit" => {
            let text = fs::read_to_string(path).map_err(|e| e.to_string())?;
            println!("{}", lower::emit(&text, key)?);
        }
        _ => return Err("rattle-syn scan <path> | emit <file.rs> <name | Type::name>".into()),
    }
    Ok(())
}
fn main() {
    if let Err(e) = run() {
        eprintln!("{e}");
        std::process::exit(1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn features() {
        let mut scan = Scan::default();
        scan.visit_file(&syn::parse_file("fn f(n:u32)->(u32,u32){const K:u32=1;let a=n>>K;if a==0{(0,0)}else{match a {1=>(1,2),_=>(2,3)}}}").unwrap());
        assert_eq!(scan.rows.len(), 1);
        for k in ["if", "match", "let", "const", "shift"] {
            assert_eq!(scan.features[k], 1)
        }
        assert_eq!(scan.features["tuple"], 3);
    }
}
