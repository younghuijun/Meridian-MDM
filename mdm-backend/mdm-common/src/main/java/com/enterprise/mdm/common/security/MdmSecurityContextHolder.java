package com.enterprise.mdm.common.security;

public final class MdmSecurityContextHolder {
    private static final ThreadLocal<MdmSecurityContext> HOLDER = new ThreadLocal<>();

    private MdmSecurityContextHolder() {}

    public static void set(MdmSecurityContext ctx) {
        HOLDER.set(ctx);
    }

    public static MdmSecurityContext get() {
        MdmSecurityContext ctx = HOLDER.get();
        return ctx != null ? ctx : MdmSecurityContext.defaultSuperAdmin();
    }

    public static void clear() {
        HOLDER.remove();
    }
}
