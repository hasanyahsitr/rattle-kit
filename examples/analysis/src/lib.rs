pub mod math;

pub fn add(a: u32, b: u32) -> u32 {
    a + b
}

pub fn choose(x: u32, y: u32) -> u32 {
    if x > y { x } else { y }
}

pub fn quotient(x: u32, y: u32) -> u32 {
    x / y
}
