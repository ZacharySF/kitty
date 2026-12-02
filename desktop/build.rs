fn main() {
    println!("cargo:rustc-env=KITTY_TARGET_TRIPLE={}", std::env::var("TARGET").unwrap());
    println!("cargo:rerun-if-env-changed=KITTY_SOURCE_COMMIT");
    tauri_build::build();
}
