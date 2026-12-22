import java.util.*;
public class Main {
  static class Q { int net_price = 3; }
  static List<Object> f(List<Object> xs) {
    List<Object> r = new ArrayList<>();
    for (Object x : xs) {
      if (x != null) {
        if (x instanceof Integer n && n > 1) {
          r.add(n);
        }
      }
    }
    for (Object x : xs) {
      if (x instanceof String s) {
        r.add(s.length());
        r.add("""
            text
              block
            """);
      }
    }
    boolean b = false;
    for (int i = 0; i < 3; i++) {
      if (b = i > 0) {
        if (i == 1 || i == 2) {
          r.add(b);
        }
      }
    }
    Q q = new Q();
    int net_price = q.net_price + 1;
    q.net_price = net_price;
    r.add(q.net_price);
    return r;
  }
  public static void main(String[] a) { System.out.println(f(Arrays.asList(null, 1, 2, "abc"))); }
}
