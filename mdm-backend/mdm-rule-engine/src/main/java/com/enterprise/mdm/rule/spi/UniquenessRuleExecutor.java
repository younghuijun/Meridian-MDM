package com.enterprise.mdm.rule.spi;

import com.enterprise.mdm.common.constant.MdmConstants;
import com.enterprise.mdm.common.util.MaskingUtil;
import com.enterprise.mdm.rule.cache.CompiledRule;
import com.enterprise.mdm.rule.dto.ValidationIssueDto;
import com.enterprise.mdm.rule.entity.MdmBusinessRule;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Component
@RequiredArgsConstructor
public class UniquenessRuleExecutor implements RuleExecutor {

    private final CrossEntityFieldResolver fieldResolver;

    @Override
    public String supportPattern() {
        return "UNIQUENESS_CHECK";
    }

    @Override
    public List<ValidationIssueDto> execute(
            CompiledRule compiled,
            Map<String, Object> record,
            String modelKey,
            String entityKey,
            String versionId,
            List<Map<String, Object>> peerRecords) {
        MdmBusinessRule rule = compiled.getRule();
        JsonNode cfg = compiled.getUniquenessConfigNode();
        if (cfg == null) return List.of();

        List<String> fields = new ArrayList<>();
        if (cfg.has("fields") && cfg.get("fields").isArray()) {
            cfg.get("fields").forEach(n -> fields.add(n.asText()));
        }
        if (fields.isEmpty()) {
            fields.add(rule.getActionField() != null ? rule.getActionField() : MdmConstants.FIELD_CODE);
        }

        String norm = cfg.has("normalization") ? cfg.get("normalization").asText("exact") : "exact";
        String severity = "WARN".equalsIgnoreCase(rule.getActionType()) ? "WARN" : "BLOCK";
        String primaryField = String.join(" + ", fields);
        String now = LocalTime.now().format(DateTimeFormatter.ofPattern("HH:mm:ss"));

        // 1. 保留字检查
        if (cfg.has("reservedWords") && cfg.get("reservedWords").isArray()) {
            for (JsonNode w : cfg.get("reservedWords")) {
                String rw = w.asText().trim().toUpperCase(Locale.ROOT);
                for (String f : fields) {
                    String val = MaskingUtil.extractCleanValue(fieldResolver.resolveField(f, record, modelKey, entityKey, versionId));
                    if (val.toUpperCase(Locale.ROOT).equals(rw)) {
                        return List.of(ValidationIssueDto.builder()
                                .ruleId(rule.getId())
                                .ruleName(rule.getName())
                                .dimension(compiled.getResolvedDimension())
                                .pattern(supportPattern())
                                .granularity(rule.getGranularity())
                                .severity(severity)
                                .field(primaryField)
                                .currentValue(val)
                                .message(rule.getActionMessage() != null ? rule.getActionMessage() : "不允许使用保留字: " + rw)
                                .testedAt(now)
                                .build());
                    }
                }
            }
        }

        List<String> curVals = fields.stream()
                .map(f -> normalize(fieldResolver.resolveField(f, record, modelKey, entityKey, versionId), norm))
                .toList();
        if (curVals.stream().allMatch(String::isEmpty) || peerRecords == null) {
            return List.of();
        }

        String curMuid = String.valueOf(record.getOrDefault(MdmConstants.FIELD_MEMBER_MUID, ""));
        String curCode = String.valueOf(record.getOrDefault(MdmConstants.FIELD_CODE, ""));

        if ("fuzzy".equalsIgnoreCase(norm)) {
            int threshold = cfg.has("similarityThreshold") ? cfg.get("similarityThreshold").asInt(85) : 85;
            String curComposite = fields.stream()
                    .map(f -> MaskingUtil.extractCleanValue(fieldResolver.resolveField(f, record, modelKey, entityKey, versionId)))
                    .reduce((a, b) -> a + " " + b).orElse("");
            for (Map<String, Object> peer : peerRecords) {
                if (isSameRecord(peer, curMuid, curCode)) continue;
                String peerComposite = fields.stream()
                        .map(f -> MaskingUtil.extractCleanValue(peer.get(f)))
                        .reduce((a, b) -> a + " " + b).orElse("");
                int sim = similarity(curComposite, peerComposite);
                if (sim >= threshold) {
                    return List.of(ValidationIssueDto.builder()
                            .ruleId(rule.getId())
                            .ruleName(rule.getName())
                            .dimension(compiled.getResolvedDimension())
                            .pattern(supportPattern())
                            .granularity(rule.getGranularity())
                            .severity(severity)
                            .field(primaryField)
                            .currentValue(curComposite)
                            .message(rule.getActionMessage() + "（与成员 " + peer.get(MdmConstants.FIELD_CODE) + " 相似度 " + sim + "%）")
                            .testedAt(now)
                            .build());
                }
            }
            return List.of();
        }

        String curKey = String.join("||", curVals);
        for (Map<String, Object> peer : peerRecords) {
            if (isSameRecord(peer, curMuid, curCode)) continue;
            String peerKey = fields.stream()
                    .map(f -> normalize(peer.get(f), norm))
                    .reduce((a, b) -> a + "||" + b).orElse("");
            if (curKey.equals(peerKey)) {
                return List.of(ValidationIssueDto.builder()
                        .ruleId(rule.getId())
                        .ruleName(rule.getName())
                        .dimension(compiled.getResolvedDimension())
                        .pattern(supportPattern())
                        .granularity(rule.getGranularity())
                        .severity(severity)
                        .field(primaryField)
                        .currentValue(curKey)
                        .message(rule.getActionMessage() + "（与同版本成员 " + peer.get(MdmConstants.FIELD_CODE) + " 冲突）")
                        .testedAt(now)
                        .build());
            }
        }
        return List.of();
    }

    private boolean isSameRecord(Map<String, Object> peer, String curMuid, String curCode) {
        String pm = String.valueOf(peer.getOrDefault(MdmConstants.FIELD_MEMBER_MUID, ""));
        if (!curMuid.isEmpty() && curMuid.equals(pm)) return true;
        String pc = String.valueOf(peer.getOrDefault(MdmConstants.FIELD_CODE, ""));
        return !curCode.isEmpty() && curCode.equals(pc);
    }

    private String normalize(Object val, String mode) {
        String clean = MaskingUtil.extractCleanValue(val);
        if ("exact".equalsIgnoreCase(mode)) return clean;
        if ("case_trim".equalsIgnoreCase(mode) || "fuzzy".equalsIgnoreCase(mode)) {
            return clean.trim().toLowerCase(Locale.ROOT);
        }
        return clean.replaceAll("[\\s\\-_./]", "").toLowerCase(Locale.ROOT);
    }

    private int similarity(String a, String b) {
        String s1 = a.trim().toLowerCase(Locale.ROOT);
        String s2 = b.trim().toLowerCase(Locale.ROOT);
        if (s1.isEmpty() && s2.isEmpty()) return 100;
        if (s1.isEmpty() || s2.isEmpty()) return 0;
        if (s1.equals(s2)) return 100;
        int m = s1.length(), n = s2.length();
        int[][] dp = new int[m + 1][n + 1];
        for (int i = 0; i <= m; i++) dp[i][0] = i;
        for (int j = 0; j <= n; j++) dp[0][j] = j;
        for (int i = 1; i <= m; i++) {
            for (int j = 1; j <= n; j++) {
                int cost = s1.charAt(i - 1) == s2.charAt(j - 1) ? 0 : 1;
                dp[i][j] = Math.min(Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1), dp[i - 1][j - 1] + cost);
            }
        }
        int maxLen = Math.max(m, n);
        return (int) Math.round(((double) (maxLen - dp[m][n]) / maxLen) * 100);
    }
}
