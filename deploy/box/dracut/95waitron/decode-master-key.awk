{ code = code $0 }
END {
  gsub(/[ \t\r-]/, "", code)
  code = toupper(code)
  if (length(code) != 28) exit 1
  alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
  for (i = 1; i <= 28; i++) {
    digit = index(alphabet, substr(code, i, 1)) - 1
    if (digit < 0) exit 1
    remainder = (remainder * 31 + digit) % 953
    if (i > 26) {
      check = check * 31 + digit
      continue
    }
    carry = digit
    for (piece = 8; piece >= 1; piece--) {
      expanded = words[piece] * 31 + carry
      words[piece] = expanded % 65536
      carry = int(expanded / 65536)
    }
    if (carry != 0) exit 1
  }
  if (remainder != 0 || check >= 953) exit 1
  for (piece = 1; piece <= 8; piece++) printf "%04x", words[piece]
  print ""
}
