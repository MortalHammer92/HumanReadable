"""Example: a typical AI-generated function that does too many things at once.

HumanReadable should flag `build_invoice_report` with HR001 long-function,
and the numbers 40 (twice) and 3 with HR004 magic-number.
"""


def build_invoice_report(invoices, customer_name, tax_rate, currency):
    report_lines = []
    report_lines.append(f"Invoice report for {customer_name}")
    report_lines.append("=" * 40)
    total_before_tax = 0
    total_tax = 0
    paid_count = 0
    unpaid_count = 0
    overdue_count = 0
    for invoice in invoices:
        amount = invoice["amount"]
        tax = amount * tax_rate
        total_before_tax += amount
        total_tax += tax
        if invoice["status"] == "paid":
            paid_count += 1
            status_label = "Paid"
        elif invoice["status"] == "overdue":
            overdue_count += 1
            status_label = "OVERDUE"
        else:
            unpaid_count += 1
            status_label = "Waiting"
        line = f"{invoice['number']}: {amount:.2f} {currency} + tax {tax:.2f} ({status_label})"
        report_lines.append(line)
    report_lines.append("-" * 40)
    report_lines.append(f"Total before tax: {total_before_tax:.2f} {currency}")
    report_lines.append(f"Total tax: {total_tax:.2f} {currency}")
    report_lines.append(f"Total: {total_before_tax + total_tax:.2f} {currency}")
    report_lines.append(f"Paid: {paid_count}")
    report_lines.append(f"Waiting: {unpaid_count}")
    report_lines.append(f"Overdue: {overdue_count}")
    if invoices:
        average_amount = total_before_tax / len(invoices)
        report_lines.append(f"Average invoice: {average_amount:.2f} {currency}")
    else:
        report_lines.append("No invoices this period.")
    largest = max((invoice["amount"] for invoice in invoices), default=0)
    report_lines.append(f"Largest invoice: {largest:.2f} {currency}")
    if overdue_count > 0:
        report_lines.append("Warning: some invoices are overdue.")
    if overdue_count > 3:
        report_lines.append("Please contact the customer.")
    if paid_count == len(invoices):
        report_lines.append("All invoices are paid. Thank you!")
    return "\n".join(report_lines)


def format_amount(amount, currency):
    return f"{amount:.2f} {currency}"
