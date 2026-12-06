package cn.hpc.term;

import java.util.*;

/** Minimal, dependency-free JSON parser/serializer. Object -> LinkedHashMap, Array -> ArrayList. */
public final class Json {
    private Json() {}

    public static Object parse(String s) {
        if (s == null) throw new IllegalArgumentException("JSON is null");
        Parser p = new Parser(s);
        Object v = p.value();
        p.ws();
        if (p.i < p.n) throw new IllegalArgumentException("JSON trailing characters at " + p.i);
        return v;
    }

    public static JsonObject object() { return new JsonObject(); }
    public static String opt(Object o, String key, String def) {
        Object v = asObj(o).get(key);
        return v == null ? def : String.valueOf(v);
    }
    public static ArrayList<Object> array() { return new ArrayList<>(); }

    @SuppressWarnings("unchecked")
    public static LinkedHashMap<String,Object> asObj(Object o) {
        return o instanceof Map ? (LinkedHashMap<String,Object>) o : object();
    }
    @SuppressWarnings("unchecked")
    public static ArrayList<Object> asArr(Object o) {
        return o instanceof List ? (ArrayList<Object>) o : array();
    }
    public static String str(Object o) { return o == null ? "" : String.valueOf(o); }
    public static String opt(Object o, String key) { return str(asObj(o).get(key)); }
    public static boolean bool(Object o) { return o instanceof Boolean ? (Boolean) o : Boolean.parseBoolean(str(o)); }
    public static long num(Object o) {
        if (o instanceof Number) return ((Number) o).longValue();
        try { return Long.parseLong(str(o)); } catch (Exception e) { return 0; }
    }
    public static double dbl(Object o) {
        if (o instanceof Number) return ((Number) o).doubleValue();
        try { return Double.parseDouble(str(o)); } catch (Exception e) { return 0; }
    }

    public static String stringify(Object o) {
        StringBuilder b = new StringBuilder();
        write(o, b);
        return b.toString();
    }

    private static void write(Object o, StringBuilder b) {
        if (o == null) { b.append("null"); return; }
        if (o instanceof String) { quote((String) o, b); return; }
        if (o instanceof Boolean || o instanceof Number) { b.append(o); return; }
        if (o instanceof Map) {
            b.append('{'); boolean first = true;
            for (Map.Entry<?,?> e : ((Map<?,?>) o).entrySet()) {
                if (!first) b.append(','); first = false;
                quote(String.valueOf(e.getKey()), b); b.append(':'); write(e.getValue(), b);
            }
            b.append('}'); return;
        }
        if (o instanceof Iterable) {
            b.append('['); boolean first = true;
            for (Object x : (Iterable<?>) o) { if (!first) b.append(','); first = false; write(x, b); }
            b.append(']'); return;
        }
        quote(String.valueOf(o), b);
    }

    private static void quote(String s, StringBuilder b) {
        b.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\b': b.append("\\b"); break;
                case '\f': b.append("\\f"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                default:
                    if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
                    else b.append(c);
            }
        }
        b.append('"');
    }

    private static final class Parser {
        final String s; final int n; int i = 0;
        Parser(String s) { this.s = s; this.n = s.length(); }
        void ws() { while (i < n && Character.isWhitespace(s.charAt(i))) i++; }
        Object value() {
            ws();
            if (i >= n) throw new IllegalArgumentException("Unexpected end of JSON");
            char c = s.charAt(i);
            if (c == '{') return obj();
            if (c == '[') return arr();
            if (c == '"') return str();
            if (c == 't') { lit("true"); return Boolean.TRUE; }
            if (c == 'f') { lit("false"); return Boolean.FALSE; }
            if (c == 'n') { lit("null"); return null; }
            return number();
        }
        void lit(String w) { if (!s.startsWith(w, i)) throw new IllegalArgumentException("Bad literal at " + i); i += w.length(); }
        LinkedHashMap<String,Object> obj() {
            LinkedHashMap<String,Object> m = new LinkedHashMap<>(); i++;
            ws();
            if (i < n && s.charAt(i) == '}') { i++; return m; }
            while (i < n) {
                ws();
                String k = str(); ws();
                if (i >= n || s.charAt(i) != ':') throw new IllegalArgumentException("Expected ':' at " + i);
                i++;
                m.put(k, value()); ws();
                if (i < n && s.charAt(i) == ',') { i++; continue; }
                if (i < n && s.charAt(i) == '}') { i++; break; }
                throw new IllegalArgumentException("Expected ',' or '}' at " + i);
            }
            return m;
        }
        ArrayList<Object> arr() {
            ArrayList<Object> a = new ArrayList<>(); i++; ws();
            if (i < n && s.charAt(i) == ']') { i++; return a; }
            while (i < n) {
                a.add(value()); ws();
                if (i < n && s.charAt(i) == ',') { i++; continue; }
                if (i < n && s.charAt(i) == ']') { i++; break; }
                throw new IllegalArgumentException("Expected ',' or ']' at " + i);
            }
            return a;
        }
        String str() {
            ws();
            if (i >= n || s.charAt(i) != '"') throw new IllegalArgumentException("Expected string at " + i);
            i++;
            StringBuilder b = new StringBuilder();
            while (i < n) {
                char c = s.charAt(i++);
                if (c == '"') return b.toString();
                if (c == '\\') {
                    if (i >= n) break;
                    char e = s.charAt(i++);
                    switch (e) {
                        case '"': b.append('"'); break;
                        case '\\': b.append('\\'); break;
                        case '/': b.append('/'); break;
                        case 'b': b.append('\b'); break;
                        case 'f': b.append('\f'); break;
                        case 'n': b.append('\n'); break;
                        case 'r': b.append('\r'); break;
                        case 't': b.append('\t'); break;
                        case 'u':
                            if (i + 4 > n) throw new IllegalArgumentException("Bad unicode escape");
                            b.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; break;
                        default: b.append(e);
                    }
                } else b.append(c);
            }
            throw new IllegalArgumentException("Unterminated string");
        }
        Number number() {
            int st = i;
            while (i < n && (Character.isDigit(s.charAt(i)) || s.charAt(i) == '-' || s.charAt(i) == '+' || s.charAt(i) == '.' || s.charAt(i) == 'e' || s.charAt(i) == 'E')) i++;
            if (st == i) throw new IllegalArgumentException("Bad number at " + i);
            String t = s.substring(st, i);
            try {
                if (t.contains(".") || t.contains("e") || t.contains("E")) return Double.parseDouble(t);
                return Long.parseLong(t);
            } catch (NumberFormatException ex) { throw new IllegalArgumentException("Bad number: " + t); }
        }
    }
}
