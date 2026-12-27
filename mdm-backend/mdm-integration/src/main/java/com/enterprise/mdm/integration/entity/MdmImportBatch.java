package com.enterprise.mdm.integration.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

@Data
@TableName("mdm_import_batch")
public class MdmImportBatch {
    @TableId
    private String id;
    private String batchNo;
    private String modelKey;
    private String versionId;
    private String versionName;
    private String importMethod; // EXCEL / API / STAGING
    private String sourceSystem;
    private String targetEntity;
    private String stagingTableName;
    private String fileName;
    private Integer totalCount;
    private Integer successCount;
    private Integer warningCount;
    private Integer errorCount;
    private Integer skippedCount;
    private Integer mergedCount;
    private Integer createCount;
    private Integer updateCount;
    private Integer deleteCount;
    private String status; // AWAITING_DATA / STAGED / VALIDATED / HAS_ERRORS / PARTIAL_MERGED / MERGED
    private String createdBy;
    private String createdAt;
    private String mergedAt;
}
