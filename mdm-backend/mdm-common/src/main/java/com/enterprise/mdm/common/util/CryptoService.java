package com.enterprise.mdm.common.util;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;

/**
 * 应用层数据加密与盲索引服务：
 * - 存储加密：AES-256-GCM 随机 IV 信封格式 ENC:v1:<base64_iv>:<base64_cipher_tag>
 * - 盲索引：HMAC-SHA256 归一化摘要（用于密文列等值检索与唯一性查重）
 * - 凭证摘要：SHA-256（用于订阅 API Key 不可逆哈希存储）
 */
@Component
public class CryptoService {

    public static final String CIPHER_PREFIX = "ENC:v1:";
    private static final int GCM_IV_LENGTH = 12;
    private static final int GCM_TAG_BITS = 128;
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final SecretKeySpec aesKeySpec;
    private final SecretKeySpec hmacKeySpec;

    public CryptoService(
            @Value("${mdm.security.master-key:MeridianMdmAes256MasterKey2026!!}") String masterKey,
            @Value("${mdm.security.blind-index-pepper:MeridianMdmHmacSha256BlindIndexPepper2026!!}") String blindIndexPepper) {
        this.aesKeySpec = new SecretKeySpec(sha256Bytes(masterKey), "AES");
        this.hmacKeySpec = new SecretKeySpec(sha256Bytes(blindIndexPepper), "HmacSHA256");
    }

    public boolean isEncrypted(Object val) {
        return val != null && String.valueOf(val).startsWith(CIPHER_PREFIX);
    }

    /**
     * 幂等加密：null/空串原样返回，已带 ENC:v1: 前缀的密文不重复加密
     */
    public String encrypt(Object plainVal) {
        if (plainVal == null) return null;
        String plain = String.valueOf(plainVal);
        if (plain.isEmpty() || plain.startsWith(CIPHER_PREFIX)) {
            return plain;
        }
        try {
            byte[] iv = new byte[GCM_IV_LENGTH];
            SECURE_RANDOM.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, aesKeySpec, new GCMParameterSpec(GCM_TAG_BITS, iv));
            byte[] encrypted = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            return CIPHER_PREFIX
                    + Base64.getEncoder().encodeToString(iv)
                    + ":"
                    + Base64.getEncoder().encodeToString(encrypted);
        } catch (Exception e) {
            throw new IllegalStateException("AES-256-GCM 加密失败", e);
        }
    }

    /**
     * 幂等解密：非密文格式（兼容历史明文）直接原样返回
     */
    public String decrypt(Object cipherVal) {
        if (cipherVal == null) return null;
        String raw = String.valueOf(cipherVal);
        if (!raw.startsWith(CIPHER_PREFIX)) {
            return raw;
        }
        try {
            String body = raw.substring(CIPHER_PREFIX.length());
            int sep = body.indexOf(':');
            if (sep <= 0) return raw;
            byte[] iv = Base64.getDecoder().decode(body.substring(0, sep));
            byte[] encrypted = Base64.getDecoder().decode(body.substring(sep + 1));
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, aesKeySpec, new GCMParameterSpec(GCM_TAG_BITS, iv));
            byte[] plainBytes = cipher.doFinal(encrypted);
            return new String(plainBytes, StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new IllegalStateException("AES-256-GCM 解密失败", e);
        }
    }

    /**
     * 计算 HMAC-SHA256 盲索引（归一化 trim + lowercase，64 位十六进制串）
     */
    public String blindIndex(Object plainVal) {
        if (plainVal == null) return null;
        String plain = isEncrypted(plainVal) ? decrypt(plainVal) : String.valueOf(plainVal);
        String normalized = plain == null ? "" : plain.trim().toLowerCase(Locale.ROOT);
        if (normalized.isEmpty()) return null;
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(hmacKeySpec);
            byte[] digest = mac.doFinal(normalized.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception e) {
            throw new IllegalStateException("HMAC-SHA256 盲索引计算失败", e);
        }
    }

    /**
     * 不可逆 SHA-256 十六进制摘要（用于 API Key 落库保护）
     */
    public String sha256Hex(String input) {
        if (input == null) return null;
        return HexFormat.of().formatHex(sha256Bytes(input));
    }

    private byte[] sha256Bytes(String text) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return md.digest((text == null ? "" : text).getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 摘要初始化失败", e);
        }
    }
}
