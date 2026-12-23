fn main() {
    // Without this, a new icon does not reach an incremental build.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
