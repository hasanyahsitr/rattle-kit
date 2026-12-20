export const samples = [
  {
    title: 'Bounds-checked Vec',
    code: `ghost { from native.List use get_elem? };

// İndeksin sınırlar içinde olduğunu kanıtla.
#[total]
pub fn read_at(
    values: &Vec<u32>,
    index: usize,
) -> u32
    requires { index < length values.now }
    ensures { get_elem? values.now index ≡ Some result }
{
    values[index]
}`,
  },
  {
    title: 'Safe Overflow-free Math',
    code: `// Toplamın u32 aralığında kalması gerekir.
#[total]
pub fn add(a: u32, b: u32) -> u32
    requires { a + b < 2 ^ 32 }
    ensures { result ≡ a + b }
{
    a + b
}`,
  },
  {
    title: 'Rust → Rattle karşılaştırması',
    code: `pub fn double(x: u16) -> u16 {
    x + x
}`,
  },
]
