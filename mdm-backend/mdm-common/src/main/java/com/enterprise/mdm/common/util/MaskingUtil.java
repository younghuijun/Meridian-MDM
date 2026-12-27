package com.enterprise.mdm.common.util;

public final class MaskingUtil {
    private MaskingUtil() {}

    public static Object maskValue(Object val, String maskRule) {
        if (val == null || maskRule == null || "none".equalsIgnoreCase(maskRule)) {
            return val;
        }
        String str = String.valueOf(val);
        if (str.isBlank()) {
            return val;
        }
        return switch (maskRule.toLowerCase()) {
            case "phone" -> str.length() >= 7
                    ? str.substring(0, 3) + "****" + str.substring(str.length() - 4)
                    : "***";
            case "idcard" -> str.length() >= 10
                    ? str.substring(0, 4) + "**********" + str.substring(str.length() - 4)
                    : "****";
            case "amount" -> "****.**";
            default -> "***";
        };
    }

    /**
     * 提取域引用 "Code {Name}" 中的 Code 部分
     */
    public static String extractCleanValue(Object val) {
        if (val == null) return "";
        String str = String.valueOf(val).trim();
        int idx = str.indexOf(" {");
        return idx > -1 ? str.substring(0, idx).trim() : str;
    }
}
