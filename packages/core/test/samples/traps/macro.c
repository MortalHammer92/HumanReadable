#include <stdio.h>
#define EITHER a || b
#define either_one a || b
#define ABOVE(x) x > 1 || b
static void first(int a, int b, int c) {
    if (c) {
        if (EITHER) { printf("A%d%d%d ", a, b, c); }
    }
}
static void second(int a, int b, int c) {
    if (c) {
        if (either_one) { printf("B%d%d%d ", a, b, c); }
    }
}
static void third(int a, int b, int c) {
    if (ABOVE(a)) {
        if (c) { printf("C%d%d%d ", a, b, c); }
    }
}
static void fourth(int a, int b, int c) {
    if (c == 1) {
        if (a == either_one) { printf("D%d%d%d ", a, b, c); }
    }
}
static void fifth(int a, int b, int c) {
    for (int k = 0; k < 2; k++) {
        if (either_one) {
            printf("E%d%d%d ", a, b, c);
            a = 0;
        }
    }
}
int main(void) {
    for (int k = 0; k < 12; k++) {
        int a = k / 4, b = k / 2 % 2, c = k % 2;
        first(a, b, c);
        second(a, b, c);
        third(a, b, c);
        fourth(a, b, c);
        fifth(a, b, c);
    }
    return 0;
}
