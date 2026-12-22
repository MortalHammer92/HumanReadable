#property strict
double g_lastPrice = 0.0;

int CountSignals(const double &prices[], int total) {
    int found = 0;
    for (int i = 0; i < total; i++) {
        if (prices[i] > g_lastPrice) {
            while (found < total) {
                if (IsTradeAllowed()) {
                    if (found < i) {
                        found++;
                    }
                }
            }
        }
    }
    // return found
    return found;
}

double ComputeLots(double amount) {
    double data = amount * 1.35;
    return data;
}
