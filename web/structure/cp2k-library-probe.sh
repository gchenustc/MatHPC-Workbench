# Sourced by the CP2K preflight in the target working directory.
# Arguments are literal values. Only matching header metadata leaves the target.
rdt_probe_library() {
    rdt_id=$1
    rdt_type=$2
    rdt_element=$3
    rdt_name=$4
    shift 4
    rdt_state=missing-file
    rdt_unresolved=
    for rdt_requested do
        case "$rdt_requested" in
            /*) rdt_file=$rdt_requested ;;
            *) rdt_file=$PWD/$rdt_requested ;;
        esac
        if [ ! -f "$rdt_file" ] || [ ! -r "$rdt_file" ]; then
            case "$rdt_requested" in
                /*) continue ;;
            esac
            if [ -z "${CP2K_DATA_DIR:-}" ]; then
                rdt_unresolved=yes
                continue
            fi
            case "$CP2K_DATA_DIR" in
                /*) rdt_file=$CP2K_DATA_DIR/$rdt_requested ;;
                *) rdt_file=$PWD/$CP2K_DATA_DIR/$rdt_requested ;;
            esac
            [ -f "$rdt_file" ] && [ -r "$rdt_file" ] || continue
        fi
        case "$rdt_file" in
            *"$(printf '\t')"*|*'
'*) rdt_unresolved=yes; continue ;;
        esac
        rdt_state=missing-entry
        if ! rdt_record=$(LC_ALL=C RDT_NAME="$rdt_name" RDT_ELEMENT="$rdt_element" RDT_TYPE="$rdt_type" awk '
            BEGIN { a=toupper(ENVIRON["RDT_ELEMENT"]); name=toupper(ENVIRON["RDT_NAME"]); mode=ENVIRON["RDT_TYPE"]; OFS="\t" }
            {
                sub(/\r$/, "")
                sub(/[#!].*$/, "")
                if (!NF) next
                if (reading) {
                    reading=0
                    if (mode=="potential" && toupper(canonical) ~ /^GTH-/) {
                        sum=0
                        for (i=1; i<=NF && $i ~ /^[0-9]+$/ && $i<=118; i++) sum+=$i
                        if (i<=NF || sum<1 || sum>118) invalid=1
                        else valence=sum
                    } else if (mode=="basis" && (NF!=1 || $1 !~ /^[0-9]+$/ || $1<1)) invalid=1
                }
                if (toupper($1)!=a || NF<2) next
                for (i=2; i<=NF; i++) {
                    if (toupper($i)!=name) continue
                    if (++matches==1) {
                        line=NR
                        canonical=$2
                        reading=1
                        for (j=2; j<=NF; j++) {
                            alias=toupper($j)
                            if (match(alias,/-Q[0-9]+$/)) {
                                n=substr(alias,RSTART+2)+0
                                if (tag && tag!=n) invalid=1
                                tag=n
                            }
                        }
                    }
                    break
                }
            }
            END {
                if (matches>1) print "duplicate",line,canonical,"-"
                else if (matches && (reading || invalid || (valence && tag && valence!=tag))) print "malformed",line,canonical,"-"
                else if (matches) print "ok",line,canonical,(valence ? valence : tag ? tag : "-")
            }
        ' "$rdt_file" 2>/dev/null); then
            rdt_unresolved=yes
            continue
        fi
        if [ -n "$rdt_record" ]; then
            if [ -n "$rdt_unresolved" ]; then
                printf 'RDT_LIB_%s=unknown\n' "$rdt_id"
            else
                printf 'RDT_LIB_%s=%s\t%s\n' "$rdt_id" "$rdt_record" "$rdt_file"
            fi
            return
        fi
    done
    if [ -n "$rdt_unresolved" ]; then rdt_state=unknown; fi
    printf 'RDT_LIB_%s=%s\n' "$rdt_id" "$rdt_state"
}
