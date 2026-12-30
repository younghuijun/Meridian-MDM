package com.enterprise.mdm.modeling.service;

import com.enterprise.mdm.common.util.CryptoService;
import com.enterprise.mdm.common.util.IdentifierValidator;
import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.entity.MdmEntity;
import com.enterprise.mdm.modeling.entity.MdmModel;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Locale;

@Slf4j
@Service
@RequiredArgsConstructor
public class DynamicDdlService {

    private final JdbcTemplate jdbcTemplate;
    private final CryptoService cryptoService;

    public String derivePhysicalTableName(String modelKey, String entityKey) {
        String mk = IdentifierValidator.toSnakeIdentifier(modelKey != null && !modelKey.isBlank() ? modelKey : "model");
        String ek = IdentifierValidator.toSnakeIdentifier(entityKey != null && !entityKey.isBlank() ? entityKey : "entity");
        return "mdm_" + mk + "_" + ek;
    }

    public String resolvePhysicalTableName(MdmEntity entity) {
        if (entity.getTableName() != null && !entity.getTableName().isBlank()) {
            return IdentifierValidator.requireSafeIdentifier(entity.getTableName().toLowerCase(Locale.ROOT), "物理表");
        }
        return IdentifierValidator.requireSafeIdentifier(derivePhysicalTableName(entity.getModelKey(), entity.getEntityKey()), "物理表");
    }

    public String resolveStagingTableName(MdmEntity entity) {
        if (entity.getStagingTableName() != null && !entity.getStagingTableName().isBlank()) {
            return IdentifierValidator.requireSafeIdentifier(entity.getStagingTableName().trim().toLowerCase(Locale.ROOT), "暂存表");
        }
        return deriveStagingTableName(entity.getTableName(), entity.getModelKey(), entity.getEntityKey());
    }

    public String deriveStagingTableName(String tableName, String modelKey, String entityKey) {
        String raw;
        if (tableName != null && !tableName.isBlank()) {
            raw = tableName.trim().toLowerCase(Locale.ROOT);
        } else {
            String mk = (modelKey != null && !modelKey.isBlank()) ? IdentifierValidator.toSnakeIdentifier(modelKey) : "";
            String ek = (entityKey != null && !entityKey.isBlank()) ? IdentifierValidator.toSnakeIdentifier(entityKey) : "entity";
            raw = mk.isEmpty() ? ek : (mk + "_" + ek);
        }
        if (raw.startsWith("stg_")) return IdentifierValidator.requireSafeIdentifier(raw, "暂存表");
        if (raw.startsWith("mdm_")) return IdentifierValidator.requireSafeIdentifier("stg_" + raw.substring(4), "暂存表");
        return IdentifierValidator.requireSafeIdentifier(IdentifierValidator.toSnakeIdentifier("stg_" + raw), "暂存表");
    }

    public String deriveStagingTableName(String tableName, String entityKey) {
        return deriveStagingTableName(tableName, null, entityKey);
    }

    public String resolveColumnName(MdmAttribute attr) {
        if (attr.getColumnName() != null && !attr.getColumnName().isBlank()) {
            return IdentifierValidator.requireSafeIdentifier(attr.getColumnName().toLowerCase(Locale.ROOT), "物理列");
        }
        return IdentifierValidator.toSnakeIdentifier(attr.getName());
    }

    public String resolveBlindIndexColumnName(MdmAttribute attr) {
        return IdentifierValidator.requireSafeIdentifier(resolveColumnName(attr) + "_bidx", "盲索引列");
    }

    public String mapPgType(MdmAttribute attr) {
        if (Boolean.TRUE.equals(attr.getEncrypted())) {
            return "TEXT";
        }
        String dt = attr.getDataType() == null ? "String" : attr.getDataType();
        return switch (dt) {
            case "Number" -> "NUMERIC(20, 6)";
            case "Date" -> "VARCHAR(32)";
            case "DateTime" -> "VARCHAR(32)";
            case "DomainRef" -> "VARCHAR(255)";
            case "File", "Link" -> "TEXT";
            default -> {
                int len = attr.getLength() != null && attr.getLength() > 0 ? attr.getLength() : 255;
                yield len > 4000 ? "TEXT" : "VARCHAR(" + len + ")";
            }
        };
    }

    /**
     * 根据实体与属性元数据创建/同步动态物理表族：主表、事务审计表(_tr)、批注表(_an)、暂存表(stg_*)
     */
    public void syncEntityPhysicalTables(MdmEntity entity, List<MdmAttribute> attributes) {
        String table = resolvePhysicalTableName(entity);
        String trTable = IdentifierValidator.requireSafeIdentifier(table + "_tr", "事务表");
        String anTable = IdentifierValidator.requireSafeIdentifier(table + "_an", "批注表");

        StringBuilder ddl = new StringBuilder();
        ddl.append("CREATE TABLE IF NOT EXISTS ").append(table).append(" (\n")
           .append("    id BIGSERIAL PRIMARY KEY,\n")
           .append("    muid VARCHAR(64) NOT NULL,\n")
           .append("    version_id VARCHAR(64) NOT NULL,\n")
           .append("    code VARCHAR(128) NOT NULL,\n")
           .append("    name VARCHAR(256) NOT NULL,\n")
           .append("    member_type VARCHAR(32) NOT NULL DEFAULT 'Leaf',\n")
           .append("    validation_status VARCHAR(32) NOT NULL DEFAULT '验证成功',\n")
           .append("    input_status VARCHAR(32) NOT NULL DEFAULT '已发布',\n")
           .append("    revision_id BIGINT NOT NULL DEFAULT 1,\n")
           .append("    validation_issues JSONB,\n")
           .append("    active_status BOOLEAN NOT NULL DEFAULT TRUE,\n")
           .append("    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,\n")
           .append("    created_by VARCHAR(64) DEFAULT 'system',\n")
           .append("    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,\n")
           .append("    updated_by VARCHAR(64) DEFAULT 'system',\n")
           .append("    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP\n")
           .append(")");
        jdbcTemplate.execute(ddl.toString());
        jdbcTemplate.execute("ALTER TABLE " + table + " ADD COLUMN IF NOT EXISTS active_status BOOLEAN NOT NULL DEFAULT TRUE");

        jdbcTemplate.execute("CREATE UNIQUE INDEX IF NOT EXISTS uk_" + table + "_ver_code ON " + table + " (version_id, code)");
        jdbcTemplate.execute("CREATE INDEX IF NOT EXISTS idx_" + table + "_ver_del ON " + table + " (version_id, is_deleted)");

        if (attributes != null) {
            for (MdmAttribute attr : attributes) {
                if ("Code".equalsIgnoreCase(attr.getName()) || "Name".equalsIgnoreCase(attr.getName())) {
                    continue;
                }
                addAttributeColumn(table, attr);
            }
        }

        // 事务日志表 (_tr)
        jdbcTemplate.execute("""
                CREATE TABLE IF NOT EXISTS %s (
                    id VARCHAR(64) PRIMARY KEY,
                    version_id VARCHAR(64) NOT NULL,
                    member_code VARCHAR(128) NOT NULL,
                    member_name VARCHAR(256) NOT NULL,
                    action VARCHAR(32) NOT NULL,
                    operator VARCHAR(64) NOT NULL,
                    timestamp VARCHAR(32) NOT NULL,
                    revision_id BIGINT NOT NULL,
                    diffs JSONB NOT NULL,
                    snapshot_before JSONB
                )
                """.formatted(trTable));
        jdbcTemplate.execute("CREATE INDEX IF NOT EXISTS idx_" + trTable + "_code ON " + trTable + " (version_id, member_code)");

        // 成员批注表 (_an)
        jdbcTemplate.execute("""
                CREATE TABLE IF NOT EXISTS %s (
                    id VARCHAR(64) PRIMARY KEY,
                    version_id VARCHAR(64) NOT NULL,
                    member_code VARCHAR(128) NOT NULL,
                    author VARCHAR(64) NOT NULL,
                    role VARCHAR(64),
                    content TEXT NOT NULL,
                    timestamp VARCHAR(32) NOT NULL,
                    tag VARCHAR(32)
                )
                """.formatted(anTable));
        jdbcTemplate.execute("CREATE INDEX IF NOT EXISTS idx_" + anTable + "_code ON " + anTable + " (version_id, member_code)");

        syncStagingTable(entity, attributes);

        log.info("Synchronized physical tables for entity {}.{}: {} (staging: {})", entity.getModelKey(), entity.getEntityKey(), table, resolveStagingTableName(entity));
    }

    public void syncStagingTable(MdmEntity entity, List<MdmAttribute> attributes) {
        String stgTable = resolveStagingTableName(entity);
        jdbcTemplate.execute("""
                CREATE TABLE IF NOT EXISTS %s (
                    id              BIGSERIAL PRIMARY KEY,
                    batch_id        VARCHAR(64) NOT NULL,
                    import_type     INT NOT NULL DEFAULT 0,
                    import_status   VARCHAR(32) NOT NULL DEFAULT 'PENDING',
                    code            VARCHAR(128) NOT NULL,
                    name            VARCHAR(256),
                    error_messages  JSONB,
                    created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """.formatted(stgTable));
        String batchIdxName = "idx_" + stgTable + "_batch_id";
        if (batchIdxName.length() > 63) {
            batchIdxName = batchIdxName.substring(0, 63);
        }
        jdbcTemplate.execute("CREATE INDEX IF NOT EXISTS " + batchIdxName + " ON " + stgTable + " (batch_id)");
        if (attributes != null) {
            for (MdmAttribute attr : attributes) {
                addStagingAttributeColumn(stgTable, attr);
            }
        }
    }

    public void addAttributeColumn(String tableName, MdmAttribute attr) {
        String safeTable = IdentifierValidator.requireSafeIdentifier(tableName, "物理表");
        String col = resolveColumnName(attr);
        if (isSystemReservedColumn(col)) {
            return;
        }
        String pgType = mapPgType(attr);
        String sql = "ALTER TABLE " + safeTable + " ADD COLUMN IF NOT EXISTS " + col + " " + pgType;
        jdbcTemplate.execute(sql);

        if (Boolean.TRUE.equals(attr.getEncrypted())) {
            // 若已有列原为非 TEXT 类型，安全转换为 TEXT 以容纳 AES-256-GCM 密文
            jdbcTemplate.execute("ALTER TABLE " + safeTable + " ALTER COLUMN " + col + " TYPE TEXT USING CAST(" + col + " AS TEXT)");
            String bidxCol = resolveBlindIndexColumnName(attr);
            jdbcTemplate.execute("ALTER TABLE " + safeTable + " ADD COLUMN IF NOT EXISTS " + bidxCol + " VARCHAR(64)");
            String idxName = "idx_" + safeTable + "_" + bidxCol;
            if (idxName.length() > 63) {
                idxName = idxName.substring(0, 63);
            }
            jdbcTemplate.execute("CREATE INDEX IF NOT EXISTS " + idxName + " ON " + safeTable + " (" + bidxCol + ")");
        }
    }

    /**
     * 当属性开启落库加密时，对存量尚未加密的明文记录执行一次性原地加密与盲索引回填
     */
    public void backfillEncryptedColumn(String tableName, MdmAttribute attr) {
        if (!Boolean.TRUE.equals(attr.getEncrypted())) return;
        String safeTable = IdentifierValidator.requireSafeIdentifier(tableName, "物理表");
        String col = resolveColumnName(attr);
        if (isSystemReservedColumn(col)) return;
        String bidxCol = resolveBlindIndexColumnName(attr);
        List<java.util.Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, " + col + " AS val, " + bidxCol + " AS bidx FROM " + safeTable + " WHERE " + col + " IS NOT NULL"
        );
        for (java.util.Map<String, Object> row : rows) {
            Object id = row.get("id");
            Object val = row.get("val");
            Object bidx = row.get("bidx");
            if (val == null || String.valueOf(val).isBlank()) continue;
            boolean alreadyEnc = cryptoService.isEncrypted(val);
            if (alreadyEnc && bidx != null && !String.valueOf(bidx).isBlank()) {
                continue;
            }
            String plain = alreadyEnc ? cryptoService.decrypt(val) : String.valueOf(val);
            String cipher = alreadyEnc ? String.valueOf(val) : cryptoService.encrypt(plain);
            String blindIdx = cryptoService.blindIndex(plain);
            jdbcTemplate.update(
                    "UPDATE " + safeTable + " SET " + col + " = ?, " + bidxCol + " = ? WHERE id = ?",
                    cipher, blindIdx, id
            );
        }
    }

    public void addStagingAttributeColumn(String stagingTableName, MdmAttribute attr) {
        if (stagingTableName == null || stagingTableName.isBlank()) return;
        String safeTable = IdentifierValidator.requireSafeIdentifier(stagingTableName.trim().toLowerCase(Locale.ROOT), "暂存表");
        String col = resolveColumnName(attr);
        if (isStagingReservedColumn(col)) {
            return;
        }
        String pgType = mapPgType(attr);
        jdbcTemplate.execute("ALTER TABLE " + safeTable + " ADD COLUMN IF NOT EXISTS " + col + " " + pgType);
    }

    public void renameAttributeColumn(String tableName, String oldCol, String newCol) {
        renameColumnInternal(tableName, oldCol, newCol, false);
    }

    public void renameStagingAttributeColumn(String stagingTableName, String oldCol, String newCol) {
        if (stagingTableName == null || stagingTableName.isBlank()) return;
        renameColumnInternal(stagingTableName, oldCol, newCol, true);
    }

    private void renameColumnInternal(String tableName, String oldCol, String newCol, boolean isStaging) {
        String safeTable = IdentifierValidator.requireSafeIdentifier(tableName.trim().toLowerCase(Locale.ROOT), isStaging ? "暂存表" : "物理表");
        String safeOld = IdentifierValidator.requireSafeIdentifier(oldCol.toLowerCase(Locale.ROOT), "旧物理列");
        String safeNew = IdentifierValidator.requireSafeIdentifier(newCol.toLowerCase(Locale.ROOT), "新物理列");
        boolean oldReserved = isStaging ? isStagingReservedColumn(safeOld) : isSystemReservedColumn(safeOld);
        boolean newReserved = isStaging ? isStagingReservedColumn(safeNew) : isSystemReservedColumn(safeNew);
        if (safeOld.equals(safeNew) || oldReserved || newReserved) {
            return;
        }
        Integer exists = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? AND column_name = ?",
                Integer.class, safeTable, safeOld
        );
        if (exists != null && exists > 0) {
            jdbcTemplate.execute("ALTER TABLE " + safeTable + " RENAME COLUMN " + safeOld + " TO " + safeNew);
        }
    }

    public void dropAttributeColumn(String tableName, String col) {
        String safeTable = IdentifierValidator.requireSafeIdentifier(tableName, "物理表");
        String safeCol = IdentifierValidator.requireSafeIdentifier(col.toLowerCase(Locale.ROOT), "物理列");
        if (isSystemReservedColumn(safeCol)) {
            return;
        }
        jdbcTemplate.execute("ALTER TABLE " + safeTable + " DROP COLUMN IF EXISTS " + safeCol);
    }

    public void dropStagingAttributeColumn(String stagingTableName, String col) {
        if (stagingTableName == null || stagingTableName.isBlank()) return;
        String safeTable = IdentifierValidator.requireSafeIdentifier(stagingTableName.trim().toLowerCase(Locale.ROOT), "暂存表");
        String safeCol = IdentifierValidator.requireSafeIdentifier(col.toLowerCase(Locale.ROOT), "物理列");
        if (isStagingReservedColumn(safeCol)) {
            return;
        }
        jdbcTemplate.execute("ALTER TABLE IF EXISTS " + safeTable + " DROP COLUMN IF EXISTS " + safeCol);
    }

    public void dropEntityPhysicalTables(String tableName) {
        dropEntityPhysicalTables(tableName, null);
    }

    public void dropEntityPhysicalTables(String tableName, String stagingTableName) {
        if (tableName == null || tableName.isBlank()) return;
        String safeTable = IdentifierValidator.requireSafeIdentifier(tableName.toLowerCase(Locale.ROOT), "物理表");
        String trTable = IdentifierValidator.requireSafeIdentifier(safeTable + "_tr", "事务表");
        String anTable = IdentifierValidator.requireSafeIdentifier(safeTable + "_an", "批注表");
        String stgTable = (stagingTableName != null && !stagingTableName.isBlank())
                ? IdentifierValidator.requireSafeIdentifier(stagingTableName.trim().toLowerCase(Locale.ROOT), "暂存表")
                : deriveStagingTableName(safeTable, null);
        jdbcTemplate.execute("DROP TABLE IF EXISTS " + stgTable + " CASCADE");
        jdbcTemplate.execute("DROP TABLE IF EXISTS " + anTable + " CASCADE");
        jdbcTemplate.execute("DROP TABLE IF EXISTS " + trTable + " CASCADE");
        jdbcTemplate.execute("DROP TABLE IF EXISTS " + safeTable + " CASCADE");
        log.info("Dropped physical tables for {} (staging: {})", safeTable, stgTable);
    }

    public void renameEntityPhysicalTables(String oldTableName, String newTableName) {
        String safeOld = IdentifierValidator.requireSafeIdentifier(oldTableName.toLowerCase(Locale.ROOT), "旧物理表");
        String safeNew = IdentifierValidator.requireSafeIdentifier(newTableName.toLowerCase(Locale.ROOT), "新物理表");
        if (safeOld.equals(safeNew)) return;
        jdbcTemplate.execute("ALTER TABLE IF EXISTS " + safeOld + " RENAME TO " + safeNew);
        jdbcTemplate.execute("ALTER TABLE IF EXISTS " + safeOld + "_tr RENAME TO " + safeNew + "_tr");
        jdbcTemplate.execute("ALTER TABLE IF EXISTS " + safeOld + "_an RENAME TO " + safeNew + "_an");
        log.info("Renamed physical tables {} -> {}", safeOld, safeNew);
    }

    public void renameStagingTable(String oldStagingTableName, String newStagingTableName) {
        if (oldStagingTableName == null || oldStagingTableName.isBlank() || newStagingTableName == null || newStagingTableName.isBlank()) {
            return;
        }
        String safeOld = IdentifierValidator.requireSafeIdentifier(oldStagingTableName.trim().toLowerCase(Locale.ROOT), "旧暂存表");
        String safeNew = IdentifierValidator.requireSafeIdentifier(newStagingTableName.trim().toLowerCase(Locale.ROOT), "新暂存表");
        if (safeOld.equals(safeNew)) return;
        jdbcTemplate.execute("ALTER TABLE IF EXISTS " + safeOld + " RENAME TO " + safeNew);
        log.info("Renamed staging table {} -> {}", safeOld, safeNew);
    }

    public boolean isSystemReservedColumn(String col) {
        return List.of("id", "muid", "version_id", "code", "name", "member_type",
                "validation_status", "input_status", "revision_id", "validation_issues",
                "active_status", "is_deleted", "created_by", "created_at", "updated_by", "updated_at")
                .contains(col.toLowerCase(Locale.ROOT));
    }

    public boolean isStagingReservedColumn(String col) {
        String lower = col.toLowerCase(Locale.ROOT);
        return isSystemReservedColumn(lower) || List.of("batch_id", "import_type", "import_status", "error_messages").contains(lower);
    }

    /**
     * 生成前端元数据导出/代码生成所需的 DDL SQL 与 Java Entity 代码
     */
    public String generateDdlPreview(MdmModel model, MdmEntity entity, List<MdmAttribute> attributes) {
        String table = resolvePhysicalTableName(entity);
        String stgTable = entity.getStagingTableName() != null && !entity.getStagingTableName().isBlank()
                ? entity.getStagingTableName()
                : deriveStagingTableName(table, entity.getModelKey(), entity.getEntityKey());
        StringBuilder sb = new StringBuilder();
        sb.append("-- MDM 元数据驱动建表 DDL (PostgreSQL 16+)\n")
          .append("-- 模型: ").append(model.getCnName()).append(" | 实体: ").append(entity.getCnName())
          .append(" | 暂存表: ").append(stgTable).append("\n")
          .append("CREATE TABLE ").append(table).append(" (\n")
          .append("    id BIGSERIAL PRIMARY KEY,\n")
          .append("    muid VARCHAR(64) NOT NULL,\n")
          .append("    version_id VARCHAR(64) NOT NULL,\n")
          .append("    code VARCHAR(128) NOT NULL,\n")
          .append("    name VARCHAR(256) NOT NULL,\n")
          .append("    member_type VARCHAR(32) NOT NULL DEFAULT 'Leaf',\n")
          .append("    validation_status VARCHAR(32) NOT NULL DEFAULT '验证成功',\n")
          .append("    revision_id BIGINT NOT NULL DEFAULT 1,\n")
          .append("    active_status BOOLEAN NOT NULL DEFAULT TRUE,\n")
          .append("    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,\n");
        for (MdmAttribute attr : attributes) {
            String col = resolveColumnName(attr);
            if (isSystemReservedColumn(col)) continue;
            sb.append("    ").append(col).append(" ").append(mapPgType(attr));
            if (Boolean.TRUE.equals(attr.getRequired())) {
                sb.append(" NOT NULL");
            }
            sb.append(", -- ").append(attr.getLabel()).append("\n");
        }
        sb.append("    CONSTRAINT uk_").append(table).append("_ver_code UNIQUE (version_id, code)\n);");
        return sb.toString();
    }
}
