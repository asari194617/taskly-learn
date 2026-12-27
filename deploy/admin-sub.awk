# Read raw api.env without sourcing it or printing any values.
/^APP_ENV=/ {
    environments++
    environment = substr($0, length("APP_ENV=") + 1)
}
/^LEARN_ADMIN_SUB=/ {
    subjects++
    subject = substr($0, length("LEARN_ADMIN_SUB=") + 1)
    gsub(/^[[:space:]]+|[[:space:]]+$/, "", subject)
}
END {
    if (environments != 1 || (environment != "qa" && environment != "production") || subjects > 1)
        exit 1
    if (environment == "qa" && subject == "")
        exit 0
    if (subject !~ /^[1-9][0-9]*$/ || length(subject) > 20)
        exit 1
    # Match identity.validSub without rounding a uint64 to an awk number.
    if (length(subject) == 20 && ("id" subject) > "id18446744073709551615")
        exit 1
}
