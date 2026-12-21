fn half(x: u32) -> u32 {
    let a = x >> 1;
    if x == 0 {
        0
    } else {
        match x {
            1 => 0,
            _ => a,
        }
    }
}
