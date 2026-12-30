package com.enterprise.mdm.common.util;

public final class MaskingUtil {
    private MaskingUtil() {}

    public static Object maskValue(Object val, String maskRule) {
        if (val == null || maskRule == null || "none".equalsIgnoreCase(maskRule)) {
            return val;
        }
        String str = String.valueOf(val).trim();
        if (str.isEmpty()) {
            return val;
        }
        return switch (maskRule.toLowerCase()) {
            case "phone" -> str.length() >= 7
                    ? str.substring(0, 3) + "****" + str.substring(str.length() - 4)
                    : "***";
            case "idcard" -> str.length() >= 8
                    ? str.substring(0, 4) + "**********" + str.substring(str.length() - 4)
                    : "********";
            case "bankcard" -> {
                String clean = str.replaceAll("\\s+", "");
                yield clean.length() >= 8
                        ? clean.substring(0, 4) + " **** **** " + clean.substring(clean.length() - 4)
                        : "**** ****";
            }
            case "email" -> {
                int atIdx = str.indexOf('@');
                if (atIdx > 0) {
                    yield str.charAt(0) + "***" + str.substring(atIdx);
                }
                yield str.length() > 2 ? str.charAt(0) + "***" : "***";
            }
            case "cn_name" -> {
                if (str.length() <= 1) yield "*";
                if (str.length() == 2) yield str.charAt(0) + "*";
                yield str.charAt(0) + "*".repeat(Math.min(str.length() - 1, 3));
            }
            case "address" -> str.length() > 6
                    ? str.substring(0, 6) + "****"
                    : str.substring(0, Math.max(1, str.length() / 2)) + "****";
            case "amount" -> "****.**";
            default -> "***";
        };
    }

    /**
     * 掩码展示凭证/密钥（保留前4后4或前缀+星号）
     */
    public static String maskSecret(String secret) {
        if (secret == null || secret.isBlank()) return "";
        String s = secret.trim();
        if (s.length() <= 8) return "••••••••";
        return s.substring(0, Math.min(8, s.length() - 4)) + "••••••••••••" + s.substring(s.length() - 4);
    }

    /**
     * 根据属性配置解析生效的脱敏算法
     */
    public static String resolveEffectiveMaskRule(String maskRule, String dataType, String attrName) {
        if (maskRule != null && !maskRule.isBlank() && !"none".equalsIgnoreCase(maskRule)) {
            return maskRule;
        }
        if ("Number".equalsIgnoreCase(dataType)) {
            return "amount";
        }
        return "idcard";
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
