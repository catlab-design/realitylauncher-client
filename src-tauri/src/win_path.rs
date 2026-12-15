//! Paths handed to `java.exe` on Windows.
//!
//! The java launcher reads its command line, argument files and its own install
//! location in the ANSI code page ("language for non-Unicode programs"). A path
//! with characters outside that code page (a Thai user name on an English-locale
//! PC) reaches Java as `?` and the game or `java -version` fails. Such paths are
//! swapped for their 8.3 short form, which is plain ASCII.

use std::path::Path;

#[cfg(windows)]
mod sys {
    #[link(name = "kernel32")]
    extern "system" {
        pub fn GetACP() -> u32;
        pub fn WideCharToMultiByte(
            code_page: u32,
            flags: u32,
            wide: *const u16,
            wide_len: i32,
            out: *mut u8,
            out_len: i32,
            default_char: *const u8,
            used_default: *mut i32,
        ) -> i32;
        pub fn GetShortPathNameW(long: *const u16, short: *mut u16, len: u32) -> u32;
    }
}

/// True when `text` survives the trip through the ANSI code page unchanged.
#[cfg(windows)]
pub fn ansi_safe(text: &str) -> bool {
    if text.is_ascii() {
        return true;
    }
    const CP_ACP: u32 = 0;
    const CP_UTF8: u32 = 65001;
    const WC_NO_BEST_FIT_CHARS: u32 = 0x400;
    unsafe {
        // "Beta: Use Unicode UTF-8" turns the ANSI code page into UTF-8: everything fits.
        if sys::GetACP() == CP_UTF8 {
            return true;
        }
        let wide: Vec<u16> = text.encode_utf16().collect();
        let mut used_default = 0i32;
        let len = sys::WideCharToMultiByte(
            CP_ACP,
            WC_NO_BEST_FIT_CHARS,
            wide.as_ptr(),
            wide.len() as i32,
            std::ptr::null_mut(),
            0,
            std::ptr::null(),
            &mut used_default,
        );
        len > 0 && used_default == 0
    }
}

#[cfg(not(windows))]
pub fn ansi_safe(_text: &str) -> bool {
    true
}

#[cfg(windows)]
fn short_path(path: &str) -> Option<String> {
    let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        let len = sys::GetShortPathNameW(wide.as_ptr(), std::ptr::null_mut(), 0);
        if len == 0 {
            return None;
        }
        let mut buf = vec![0u16; len as usize];
        let written = sys::GetShortPathNameW(wide.as_ptr(), buf.as_mut_ptr(), len);
        if written == 0 || written >= len {
            return None;
        }
        buf.truncate(written as usize);
        String::from_utf16(&buf).ok()
    }
}

#[cfg(not(windows))]
fn short_path(_path: &str) -> Option<String> {
    None
}

/// `path` in a form java.exe can read: unchanged when it already fits the ANSI
/// code page, else its short name. `None` when it doesn't fit and has no usable
/// short name (8.3 names turned off on that drive, or the path doesn't exist).
pub fn java_safe(path: &str) -> Option<String> {
    if ansi_safe(path) {
        return Some(path.to_string());
    }
    short_path(path).filter(|s| ansi_safe(s))
}

/// [`java_safe`] or, failing that, the path unchanged.
pub fn java_safe_or_same(path: &Path) -> String {
    let text = path.to_string_lossy();
    java_safe(&text).unwrap_or_else(|| text.into_owned())
}

/// Swaps each unsafe root directory for its short form in every argument
/// (`-cp`, `-javaagent:`, `-D…=`, `--gameDir` and so on are all built under these
/// roots). Returns the roots that stayed unsafe because no short name exists.
pub fn rewrite_roots(args: &mut [String], roots: &[&Path]) -> Vec<String> {
    let mut roots: Vec<String> = roots
        .iter()
        .map(|r| r.to_string_lossy().trim_end_matches(['\\', '/']).to_string())
        .filter(|r| !r.is_empty() && !ansi_safe(r))
        .collect();
    // Deepest first, so an instance inside the Minecraft folder gets its own short name.
    roots.sort_by_key(|r| std::cmp::Reverse(r.len()));
    roots.dedup();

    let mut unsafe_roots = Vec::new();
    for root in roots {
        match java_safe(&root) {
            Some(short) if short != root => {
                for arg in args.iter_mut() {
                    if arg.contains(&root) {
                        *arg = arg.replace(&root, &short);
                    }
                }
            }
            _ => unsafe_roots.push(root),
        }
    }
    unsafe_roots
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ascii_is_always_safe() {
        assert!(ansi_safe(r"C:\Users\player\AppData\Roaming\.reality"));
        assert_eq!(java_safe("/home/a/b").as_deref(), Some("/home/a/b"));
    }

    #[cfg(not(windows))]
    #[test]
    fn rewrite_is_a_no_op_off_windows() {
        let mut args = vec!["-cp".to_string(), "/home/ธนา/.reality/libraries/a.jar".to_string()];
        let before = args.clone();
        assert!(rewrite_roots(&mut args, &[Path::new("/home/ธนา/.reality")]).is_empty());
        assert_eq!(args, before);
    }
}
