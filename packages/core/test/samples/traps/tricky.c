#include <stdio.h>
#define SAY(x) printf(#x "=%d ", x)
#define BOTH a && b
static int calls;
static int hit(int k) { calls = calls * 7 + k; return k % 2; }
int main(void) {
    int a = 1, b = 0, lastValue = 3;
    // set last value to 4
    lastValue = 4;
    // set last value to 5 \
    lastValue = 5;
    SAY(lastValue);
    for (int i = 0; i < 6; i++) {
        if (a = hit(i)) {
            if (BOTH || hit(i + 1)) {
                printf("%d ", i);
            }
        }
    }
    for (int i = 0; i < 6; i++) {
        if (hit(i) == 1 || i & 4) {
            switch (i) {
                case 3: goto next;
                default: printf("s%d ", i); break;
            }
            next:;
            printf("n%d ", i);
        }
    }
    if (a)
        if (b) puts("x");
        else puts("y");
    for (int i = 0; i < 3; i++) {
        if (i) {
            char text[] = "one\
        two";
            printf("%s", text);
        }
    }
    for (int i = 0; i < 3; i++) {
        if (i < 2) {
            static int seen = 0;
            seen++;
            if (seen > 1) { printf("seen%d ", seen); }
        }
    }
    printf("%d\n", calls);
    return 0;
}
