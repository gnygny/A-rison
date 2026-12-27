fn main() {
    println!("cargo:rerun-if-changed=assets/aerison.ico");
    println!("cargo:rerun-if-changed=assets/aerison-icon-64.rgba");

    #[cfg(windows)]
    {
        if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
            let mut res = winresource::WindowsResource::new();
            res.set_icon("assets/aerison.ico");
            res.set("ProductName", "Aérison");
            res.set("FileDescription", "Aérison Hi-Fi Music and Radio Player");
            res.set("CompanyName", "Aerison Audio");
            if let Err(err) = res.compile() {
                panic!("Failed to embed Windows icon resource: {err}");
            }
        }
    }
}
