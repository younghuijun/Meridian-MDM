package com.enterprise.mdm.common.util;

import com.enterprise.mdm.common.exception.MdmException;

import java.util.regex.Pattern;

public final class IdentifierValidator {
    private static final Pattern SAFE_IDENT = Pattern.compile("^[a-zA-Z_][a-zA-Z0-9_]{0,62}$");

    private IdentifierValidator() {}

    public static String requireSafeIdentifier(String identifier, String label) {
        if (identifier == null || !SAFE_IDENT.matcher(identifier).matches()) {
            throw new MdmException(400, "非法的" + label + "标识符: " + identifier);
        }
        return identifier;
    }

    public static String toSnakeIdentifier(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new MdmException(400, "标识符不能为空");
        }
        String cleaned = raw.trim().replaceAll("[^a-zA-Z0-9_]", "_");
        if (Character.isDigit(cleaned.charAt(0))) {
            cleaned = "_" + cleaned;
        }
        return cleaned.toLowerCase();
    }
}
