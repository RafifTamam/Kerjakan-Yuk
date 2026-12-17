// Mencegah jendela konsol muncul pada build rilis Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    kerjakan_yuk_lib::run();
}
