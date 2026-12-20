pub fn double(x: u16) -> u16 {
    x + x
}

pub fn length(values: &[u32]) -> usize {
    values.len()
}

pub fn identity<T>(value: T) -> T {
    value
}
