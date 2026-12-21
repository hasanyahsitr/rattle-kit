//! Narrow, fail-closed source lowering. No identifier-specific function rewrites.
//! A caller must supply an independent postcondition before requesting a proof.
use quote::ToTokens;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use syn::{spanned::Spanned, BinOp, Block, Expr, Item, Pat, Stmt, Type};
type R<T> = Result<T, String>;
fn tokens(x: &impl ToTokens) -> String {
    x.to_token_stream().to_string()
}
fn bits(t: &str) -> R<u32> {
    match t {
        "u8" => Ok(8),
        "u16" => Ok(16),
        "u32" => Ok(32),
        "u64" | "usize" => Ok(64),
        _ => Err(format!("unsupported integer type: {t}")),
    }
}
fn scalar(t: &Type) -> R<String> {
    let name = tokens(t);
    bits(&name)?;
    Ok(name)
}
fn return_type(t: &Type) -> R<String> {
    if let Type::Tuple(tuple) = t {
        if tuple.elems.len() < 2 {
            return Err("unsupported tuple size".into());
        }
        let fields = tuple.elems.iter().map(scalar).collect::<R<Vec<_>>>()?;
        Ok(format!("({})", fields.join(", ")))
    } else {
        scalar(t)
    }
}
fn name(p: &Pat) -> R<String> {
    if let Pat::Ident(id) = p {
        if id.by_ref.is_none()
            && id.mutability.is_none()
            && id.subpat.is_none()
            && id.attrs.is_empty()
        {
            return Ok(id.ident.to_string());
        }
    }
    Err(format!("unsupported pattern: {}", tokens(p)))
}
fn num(n: &syn::LitInt) -> R<u64> {
    if !n.suffix().is_empty() {
        bits(n.suffix())?;
    }
    n.base10_parse().map_err(|e| e.to_string())
}
fn width_const(p: &syn::ExprPath) -> Option<u64> {
    let path = &p.path;
    if p.qself.is_some() || path.segments.len() != 2 || path.segments.last()?.ident != "BITS" {
        return None;
    }
    bits(&path.segments.first()?.ident.to_string())
        .ok()
        .map(u64::from)
}

#[derive(Clone, Default)]
struct Scope {
    types: BTreeMap<String, String>,
    constants: BTreeMap<String, (String, u64)>,
}
impl Scope {
    fn declare(&mut self, n: &str, t: &str) -> R<()> {
        if self.types.insert(n.into(), t.into()).is_some() || self.constants.contains_key(n) {
            return Err(format!("shadowing: {n}"));
        }
        Ok(())
    }
    fn constant(&self, e: &Expr, ty: &str) -> R<u64> {
        let v = match e {
            Expr::Paren(p) => self.constant(&p.expr, ty)?,
            Expr::Lit(l) => {
                if let syn::Lit::Int(n) = &l.lit {
                    if !n.suffix().is_empty() && n.suffix() != ty {
                        return Err("mixed constant widths".into());
                    }
                    num(n)?
                } else {
                    return Err("integer expected".into());
                }
            }
            Expr::Path(p) => {
                if let Some(n) = width_const(p) {
                    n
                } else {
                    self.constants.get(&tokens(p)).ok_or("unknown constant")?.1
                }
            }
            Expr::Binary(b) => {
                let a = self.constant(&b.left, ty)?;
                let c = self.constant(&b.right, ty)?;
                match b.op {
                    BinOp::Add(_) => a.checked_add(c),
                    BinOp::Sub(_) => a.checked_sub(c),
                    BinOp::Mul(_) => a.checked_mul(c),
                    BinOp::Div(_) => a.checked_div(c),
                    BinOp::Rem(_) => a.checked_rem(c),
                    BinOp::Shl(_) if c < u64::from(bits(ty)?) => {
                        a.checked_shl(c as u32).filter(|x| (*x >> c) == a)
                    }
                    BinOp::Shr(_) if c < u64::from(bits(ty)?) => a.checked_shr(c as u32),
                    _ => None,
                }
                .ok_or("invalid constant arithmetic")?
            }
            _ => return Err("unsupported constant".into()),
        };
        if (v as u128) >= (1u128 << bits(ty)?) {
            return Err("constant overflow".into());
        }
        Ok(v)
    }
    fn infer(&self, e: &Expr) -> Option<String> {
        match e {
            Expr::Path(p) => self
                .types
                .get(&tokens(p))
                .cloned()
                .or_else(|| self.constants.get(&tokens(p)).map(|x| x.0.clone())),
            Expr::Paren(p) => self.infer(&p.expr),
            Expr::Binary(b) => self.infer(&b.left).or_else(|| self.infer(&b.right)),
            Expr::Cast(c) => Some(tokens(&c.ty)),
            Expr::Lit(l) => {
                if let syn::Lit::Int(i) = &l.lit {
                    (!i.suffix().is_empty()).then(|| i.suffix().to_owned())
                } else {
                    None
                }
            }
            Expr::If(i) => self.infer(i.then_branch.stmts.last().and_then(|s| {
                if let Stmt::Expr(e, None) = s {
                    Some(e)
                } else {
                    None
                }
            })?),
            Expr::Match(m) => self.infer(&m.arms.first()?.body),
            _ => None,
        }
    }
    fn expr(&self, e: &Expr) -> R<String> {
        match e {
            Expr::Paren(p) => self.expr(&p.expr),
            Expr::Lit(l) => match &l.lit {
                syn::Lit::Int(n) => Ok(num(n)?.to_string()),
                syn::Lit::Bool(b) => Ok(b.value.to_string()),
                _ => Err("unsupported literal".into()),
            },
            Expr::Path(p) => {
                let key = tokens(p);
                if let Some(n) = width_const(p) {
                    Ok(n.to_string())
                } else if let Some((_, n)) = self.constants.get(&key) {
                    Ok(n.to_string())
                } else if self.types.contains_key(&key) {
                    Ok(key)
                } else {
                    Err(format!("unresolved path: {key}"))
                }
            }
            Expr::Binary(b) => {
                let op = tokens(&b.op);
                if !matches!(
                    op.as_str(),
                    "+" | "-"
                        | "*"
                        | "/"
                        | "%"
                        | "<<"
                        | ">>"
                        | "&"
                        | "|"
                        | "^"
                        | "<"
                        | ">"
                        | "<="
                        | ">="
                        | "=="
                        | "!="
                        | "&&"
                        | "||"
                ) {
                    return Err(format!("unsupported operator: {op}"));
                }
                Ok(format!(
                    "({} {op} {})",
                    self.expr(&b.left)?,
                    self.expr(&b.right)?
                ))
            }
            Expr::Cast(c) => {
                let src = bits(&self.infer(&c.expr).ok_or("unknown cast width")?)?;
                let target = scalar(&c.ty)?;
                let dst = bits(&target)?;
                let mut input = self.expr(&c.expr)?;
                // Rust truncates unsigned narrowing casts, Rattle checks that they fit.
                if src > dst {
                    input = format!("({input} % {})", 1u128 << dst)
                }
                Ok(format!("({input} as {target})"))
            }
            Expr::Tuple(t) if t.elems.len() >= 2 => {
                let fields = t
                    .elems
                    .iter()
                    .map(|e| self.expr(e))
                    .collect::<R<Vec<_>>>()?;
                Ok(format!("({})", fields.join(", ")))
            }
            Expr::Block(b) if b.label.is_none() => self.block(&b.block),
            Expr::If(i) => {
                let other = &i.else_branch.as_ref().ok_or("missing else")?.1;
                Ok(format!(
                    "if {} {} else {{ {} }}",
                    self.expr(&i.cond)?,
                    self.block(&i.then_branch)?,
                    self.expr(other)?
                ))
            }
            Expr::Match(m) => {
                let test = self.expr(&m.expr)?;
                let mut arms = m.arms.iter().rev();
                let last = arms.next().ok_or("empty match")?;
                if !matches!(last.pat, Pat::Wild(_))
                    || last.guard.is_some()
                    || !last.attrs.is_empty()
                {
                    return Err("match requires final _".into());
                }
                let mut out = self.expr(&last.body)?;
                for arm in arms {
                    if arm.guard.is_some() || !arm.attrs.is_empty() {
                        return Err("match guard or attribute".into());
                    }
                    let Pat::Lit(l) = &arm.pat else {
                        return Err("literal match patterns only".into());
                    };
                    let syn::Lit::Int(k) = &l.lit else {
                        return Err("integer match patterns only".into());
                    };
                    out = format!(
                        "if {test} == {} {{ {} }} else {{ {out} }}",
                        num(k)?,
                        self.expr(&arm.body)?
                    );
                }
                Ok(out)
            }
            _ => Err(format!("unsupported expression: {}", tokens(e))),
        }
    }
    fn block(&self, b: &Block) -> R<String> {
        let mut scope = self.clone();
        let mut lines = Vec::new();
        let (tail, body) = b.stmts.split_last().ok_or("empty block")?;
        for stmt in body {
            match stmt {
                Stmt::Item(Item::Const(c)) if c.attrs.is_empty() => {
                    let ty = scalar(&c.ty)?;
                    let v = scope.constant(&c.expr, &ty)?;
                    let key = c.ident.to_string();
                    if scope.types.contains_key(&key)
                        || scope.constants.insert(key, (ty, v)).is_some()
                    {
                        return Err("shadowing constant".into());
                    }
                }
                Stmt::Local(l) if l.attrs.is_empty() => {
                    let init = l.init.as_ref().ok_or("uninitialized binding")?;
                    if init.diverge.is_some() {
                        return Err("let-else".into());
                    }
                    let e = &init.expr;
                    let (n, ty, ann) = if let Pat::Type(t) = &l.pat {
                        let ty = scalar(&t.ty)?;
                        (name(&t.pat)?, ty.clone(), format!(": {ty}"))
                    } else {
                        (
                            name(&l.pat)?,
                            scope.infer(e).unwrap_or_default(),
                            String::new(),
                        )
                    };
                    let rhs = scope.expr(e)?;
                    scope.declare(&n, &ty)?;
                    lines.push(format!("let {n}{ann} = {rhs};"))
                }
                _ => return Err(format!("unsupported statement: {}", tokens(stmt))),
            }
        }
        let Stmt::Expr(e, None) = tail else {
            return Err("missing return expression".into());
        };
        lines.push(scope.expr(e)?);
        Ok(format!("{{\n    {}\n}}", lines.join("\n    ")))
    }
}

pub fn emit(text: &str, key: &str) -> R<Value> {
    let file = syn::parse_file(text).map_err(|e| e.to_string())?;
    let mut found = Vec::new();
    for item in &file.items {
        match item {
            Item::Fn(f) if f.sig.ident == key => found.push((&f.sig, &*f.block, &f.attrs)),
            Item::Impl(i) if i.trait_.is_none() => {
                let Type::Path(t) = &*i.self_ty else { continue };
                let owner = &t.path.segments.last().ok_or("missing owner")?.ident;
                for item in &i.items {
                    if let syn::ImplItem::Fn(f) = item {
                        if format!("{owner}::{}", f.sig.ident) == key {
                            found.push((&f.sig, &f.block, &f.attrs))
                        }
                    }
                }
            }
            _ => (),
        }
    }
    if found.len() != 1 {
        return Err(format!(
            "{key}: expected one definition, got {}",
            found.len()
        ));
    }
    let (sig, body, attrs) = found[0];
    if attrs
        .iter()
        .any(|a| !a.path().is_ident("inline") && !a.path().is_ident("doc"))
        || sig.unsafety.is_some()
        || sig.asyncness.is_some()
        || sig.abi.is_some()
        || sig.variadic.is_some()
        || !sig.generics.params.is_empty()
        || sig.generics.where_clause.is_some()
    {
        return Err("unsupported function signature or attributes".into());
    }
    let mut scope = Scope::default();
    let mut args = Vec::new();
    for arg in &sig.inputs {
        let syn::FnArg::Typed(arg) = arg else {
            return Err("receiver".into());
        };
        if !arg.attrs.is_empty() {
            return Err("parameter attribute".into());
        }
        let n = name(&arg.pat)?;
        let ty = scalar(&arg.ty)?;
        scope.declare(&n, &ty)?;
        args.push(format!("{n}: {ty}"))
    }
    let syn::ReturnType::Type(_, t) = &sig.output else {
        return Err("missing return type".into());
    };
    let head = format!(
        "pub fn {}({}) -> {}",
        sig.ident,
        args.join(", "),
        return_type(t)?
    );
    let mut body = body.clone();
    let mut requires = Vec::new();
    // Convert a leading debug assertion into a visible domain restriction only.
    while let Some(Stmt::Macro(m)) = body.stmts.first() {
        if !m.mac.path.is_ident("debug_assert") || !m.attrs.is_empty() {
            return Err("unsupported macro".into());
        }
        let expr = m.mac.parse_body::<Expr>().map_err(|e| e.to_string())?;
        let Expr::Binary(ref b) = expr else {
            return Err("expected a bound".into());
        };
        if !matches!(b.op, BinOp::Lt(_))
            || !matches!(&*b.left, Expr::Path(_))
            || !matches!(&*b.right, Expr::Lit(_))
        {
            return Err("only input < literal bounds".into());
        }
        requires.push(scope.expr(&expr)?);
        body.stmts.remove(0);
    }
    let start = sig.span().byte_range().start;
    let end = body.brace_token.span.close().byte_range().end;
    Ok(
        json!({"key":key,"line":sig.fn_token.span.start().line,"rust":&text[start..end],"head":head,"requires":requires,"body":scope.block(&body)?}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn evaluates_source_instead_of_recognizing_names() {
        let code="fn f(n:u32)->(u32,u32){debug_assert!(n<100);const K:u32=(1<<6)/10+1;let q=(n*K)>>6;(q,n-q*10)}";
        let r = emit(code, "f").unwrap();
        assert_eq!(r["requires"], json!(["(n < 100)"]));
        assert_eq!(r["rust"], code);
        assert!(r["body"].as_str().unwrap().contains("n * 7"));
        assert!(emit(&code.replace("+1", "+2"), "f").unwrap()["body"]
            .as_str()
            .unwrap()
            .contains("n * 8"));
    }
    #[test]
    fn narrowing_and_widening() {
        let code =
            "struct M; impl M{ const fn take(x:u32)->u8{x as u8} fn widen(x:u8)->u32{x as u32} }";
        assert!(emit(code, "M::take").unwrap()["body"]
            .as_str()
            .unwrap()
            .contains("% 256"));
        assert!(!emit(code, "M::widen").unwrap()["body"]
            .as_str()
            .unwrap()
            .contains('%'));
    }
    #[test]
    fn branches() {
        let source = include_str!("../branch.rs");
        let result = emit(source, "half").unwrap();
        assert_eq!(result["body"].as_str().unwrap().matches("if ").count(), 2);
        assert!(result["body"].as_str().unwrap().contains("x == 1"));
    }
    #[test]
    fn unsupported_syntax_cannot_be_dropped() {
        for body in [
            "call(x)",
            "unsafe {x}",
            "let mut y=x; y",
            "debug_assert!(x>0);x",
            "const A:u8=256; x",
            "const A:u32=1<<32; x",
            "const A:u32=1/0; x",
            "match x {1 if x>2=>3,_=>4}",
            "let x=x;x",
            "foo!();x",
            "x+=1;x",
        ] {
            assert!(
                emit(&format!("fn f(x:u32)->u32{{{body}}}"), "f").is_err(),
                "{body}"
            );
        }
        assert!(emit("fn f()->u8{1} fn f()->u8{2}", "f").is_err());
        assert!(emit("unsafe fn f(x:u32)->u32{x}", "f").is_err());
    }
}
