package cn.hpc.term;

import java.util.LinkedHashMap;

/** LinkedHashMap with fluent put() for builder-style JSON construction. */
public final class JsonObject extends LinkedHashMap<String, Object> {
    @Override public JsonObject put(String key, Object value) { super.put(key, value); return this; }
    public JsonObject put(String key, String value) { super.put(key, value); return this; }
    public JsonObject put(String key, long value) { super.put(key, value); return this; }
    public JsonObject put(String key, int value) { super.put(key, value); return this; }
    public JsonObject put(String key, boolean value) { super.put(key, value); return this; }
    public JsonObject put(String key, double value) { super.put(key, value); return this; }
}
