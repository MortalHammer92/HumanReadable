package main

import "fmt"

type T struct{ net_price int }

func get(i int) (int, bool) { return i * 2, i > 0 }

func f(xs []int) []string {
	r := []string{}
	for _, x := range xs {
		if v, ok := get(x); ok {
			if w := v + 1; w > 3 {
				r = append(r, fmt.Sprint(v, w))
			}
		}
	}
	for _, x := range xs {
		if v, ok := get(x); ok {
			r = append(r, fmt.Sprint("i", v))
		}
	}
	for _, x := range xs {
		if x > 0 {
			x := x + 1
			r = append(r, fmt.Sprint("s", x), `raw
			line`)
		}
	}
	net_price := 4
	t := T{net_price: net_price}
	r = append(r, fmt.Sprint(t.net_price, net_price))
	return r
}

func main() { fmt.Printf("%q\n", f([]int{0, 1, 2, 3})) }
