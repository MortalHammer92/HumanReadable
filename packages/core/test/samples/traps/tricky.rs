use std::sync::Mutex;

struct Loud(i32);
impl Drop for Loud {
    fn drop(&mut self) {
        print!("-{} ", self.0);
    }
}
fn find(k: i32) -> Option<i32> {
    if k > 1 { Some(k) } else { None }
}
fn hit(k: i32, calls: &mut i32) -> bool {
    *calls = *calls * 7 + k;
    k % 2 == 1
}
fn lets() -> i32 {
    let mut total = 0;
    for i in 0..4 {
        if let Some(found) = find(i) {
            if found > 2 {
                total += found;
            }
        }
    }
    for i in 0..4 {
        if i > 0 {
            if let Some(found) = find(i) {
                total += found;
            }
        }
    }
    total
}
fn drops() {
    for i in 0..3 {
        if i != 1 {
            let _first = Loud(i);
            let _second = Loud(i + 10);
            print!("in ");
        }
    }
}
fn shadows() {
    let i = 5;
    for k in 0..3 {
        if i > k {
            let i = k * 2;
            print!("{} ", i);
        }
    }
}
fn locks(cell: &Mutex<i32>) {
    for _ in 0..3 {
        if *cell.lock().unwrap() < 2 {
            if *cell.lock().unwrap() >= 0 {
                *cell.lock().unwrap() += 1;
            }
        }
    }
    print!("{} ", cell.lock().unwrap());
}
fn order(calls: &mut i32) {
    for i in 0..5 {
        if hit(i, calls) || i == 2 {
            if i < 4 && hit(i + 1, calls) || i == 3 {
                print!("o{} ", i);
            }
        }
    }
}
fn labels() {
    'outer: for i in 0..3 {
        for j in 0..3 {
            if matches!(j, 1 | 2) {
                if i == 1 {
                    continue 'outer;
                }
                print!("{}{} ", i, j);
            }
        }
    }
    let mut n = 0;
    loop {
        n += 1;
        if n > 3 {
            break;
        }
    }
    let mut queue = vec![1, 2, 3];
    while let Some(next) = queue.pop() {
        if next != 2 {
            print!("q{} ", next)
        }
    }
}
fn texts(flag: bool) {
    if flag {
        if !flag == false {
            print!("{}", "one
        two \
            three");
        }
    }
}
fn values(a: bool, b: bool) -> i32 {
    // return seven
    if a { if b { return 7 } }
    if a { if b { 1 } else { 2 } } else { 3 }
}
fn main() {
    let mut calls = 1;
    println!("{}", lets());
    drops();
    shadows();
    locks(&Mutex::new(0));
    order(&mut calls);
    labels();
    texts(true);
    println!("{} {} {} {}", calls, values(true, true), values(true, false), values(false, true));
}
