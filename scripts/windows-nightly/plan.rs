//! Conservative incremental plan. Git's tree IDs already fingerprint file contents.
use std::{
    env,
    process::{Command, ExitCode},
};

#[derive(Debug, PartialEq)]
enum Plan {
    Skip,
    Web,
    Full,
}
fn classify(paths: &[u8]) -> Plan {
    let mut plan = Plan::Skip;
    for p in paths.split(|&b| b == 0).filter(|p| !p.is_empty()) {
        if p.starts_with(b"docs/") || p == b"README.md" {
            continue;
        }
        if p.starts_with(b"apps/web/src/i18n/") {
            return Plan::Full;
        }
        if p.starts_with(b"apps/web/src/")
            || p.starts_with(b"apps/web/public/")
            || p == b"apps/web/index.html"
        {
            plan = Plan::Web;
        } else {
            return Plan::Full;
        }
    }
    plan
}
fn main() -> ExitCode {
    let args: Vec<_> = env::args().skip(1).collect();
    if args.len() != 2
        || !args
            .iter()
            .all(|s| s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit()))
    {
        eprintln!("Supply two full commit IDs");
        return ExitCode::FAILURE;
    }
    let Ok(diff) = Command::new("git")
        .args(["diff", "--no-ext-diff", "--no-renames", "--name-only", "-z"])
        .args(args)
        .arg("--")
        .output()
    else {
        return ExitCode::FAILURE;
    };
    if !diff.status.success() {
        return ExitCode::FAILURE;
    }
    println!("{:?}", classify(&diff.stdout));
    ExitCode::SUCCESS
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_web() {
        assert_eq!(
            classify(b"apps/web/src/A.tsx\0apps/web/public/a.png\0docs/a.md\0"),
            Plan::Web
        );
    }
    #[test]
    fn mixed_is_full() {
        for f in [
            "packages/contracts/x.ts",
            "apps/desktop/src/a.ts",
            "apps/server/a",
            "pnpm-lock.yaml",
            "apps/web/package.json",
            "apps/web/src-fake/x",
            "apps/web/src/i18n/translations/en.json",
        ] {
            assert_eq!(
                classify(format!("apps/web/src/x\0{f}\0").as_bytes()),
                Plan::Full
            );
        }
    }
    #[test]
    fn docs_or_unchanged() {
        assert_eq!(classify(b"README.md\0docs/x\0"), Plan::Skip);
        assert_eq!(classify(&[]), Plan::Skip);
    }
}
