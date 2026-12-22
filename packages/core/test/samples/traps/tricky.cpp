#include <cstdio>
#include <memory>
#include <optional>
#include <string>
#include <type_traits>
struct Loud { int id; Loud(int i) : id(i) { printf("+%d ", id); } ~Loud() { printf("-%d ", id); } };
struct Odd { int v; explicit operator bool() const { return v; } };
static std::optional<int> find(int k) { return k > 1 ? std::optional<int>(k) : std::nullopt; }
template <typename T> void kind(T x) {
    if constexpr (std::is_integral_v<T>) {
        if (x > 1) {
            printf("int %d\n", (int)x);
        }
    }
    if (sizeof(T) > 1) {
        if constexpr (std::is_floating_point_v<T>) {
            printf("float\n");
        }
    }
}
int main() {
    int total = 0;
    for (int i = 0; i < 4; i++) {
        if (auto found = find(i)) {
            if (*found > 2) {
                total += *found;
            }
        }
    }
    for (int i = 0; i < 4; i++) {
        if (auto found = find(i); found && *found > 1) {
            total += *found;
        }
    }
    for (int i = 0; i < 3; i++) {
        if (i ? 0 : 1) {
            if ((total, i == 0)) {
                Loud loud(i);
                printf("in ");
            }
        }
    }
    int i = 5;
    for (int k = 0; k < 3; k++) {
        if (i > k) {
            int i = k * 2;
            printf("%d ", i);
        }
    }
    Odd odd{1};
    if (odd) {
        if (!odd || total) {
            printf("odd\n");
        }
    }
    int x;
    while ((x = total--) > 0) {
        if (x & 1) {
            if (x | 0) {
                printf("%s", R"(raw
        text
    )");
                break;
            }
        }
    }
    if (total) {
#ifdef NOPE
        puts("nope");
#endif
        if (x) { puts("yes"); }
    }
    do {
        if (total > 0) {
            if (total < 100) total = -1;
        }
    } while (total > 0);
    kind(3); kind(2.0); kind('a');
    printf("%d\n", total);
}
