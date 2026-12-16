# Example: a Ruby model with the usual habits of AI-generated code.
#
# HumanReadable should flag `process_data` and `data` (HR003), the comment that repeats the code
# (HR005), the fourth nesting level (HR002) and the number 500 (HR004).
class Cart
  def process_data(data)
    # set total to zero
    total = 0
    data.each do |line|
      if line.active
        line.items.each do |item|
          if item.price > 500
            total += item.price
          end
        end
      end
    end
    total
  end
end
