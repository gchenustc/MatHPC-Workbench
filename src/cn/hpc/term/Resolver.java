package cn.hpc.term;

/** 3-argument RPC callback: request id, result value (or null), error message (or null). */
@FunctionalInterface
public interface Resolver {
    void accept(String id, Object value, String error);
}
