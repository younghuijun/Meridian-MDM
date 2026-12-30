package com.enterprise.mdm;

import com.enterprise.mdm.bootstrap.MdmApplication;
import com.enterprise.mdm.common.api.PageResult;
import com.enterprise.mdm.common.constant.MdmConstants;
import com.enterprise.mdm.common.exception.MdmException;
import com.enterprise.mdm.explorer.dto.MemberQueryRequest;
import com.enterprise.mdm.explorer.dto.MemberSaveRequest;
import com.enterprise.mdm.explorer.service.ExplorerService;
import com.enterprise.mdm.integration.entity.MdmImportBatch;
import com.enterprise.mdm.integration.entity.MdmPushTarget;
import com.enterprise.mdm.integration.entity.MdmStagingRow;
import com.enterprise.mdm.integration.entity.MdmSubscriptionView;
import com.enterprise.mdm.integration.service.IntegrationService;
import com.enterprise.mdm.system.entity.SysAuditLog;
import com.enterprise.mdm.modeling.dto.EntityDetailDto;
import com.enterprise.mdm.modeling.dto.ModelDetailDto;
import com.enterprise.mdm.modeling.entity.MdmAttribute;
import com.enterprise.mdm.modeling.entity.MdmCollection;
import com.enterprise.mdm.modeling.entity.MdmCollectionMember;
import com.enterprise.mdm.modeling.entity.MdmDerivedHierarchyLevel;
import com.enterprise.mdm.modeling.entity.MdmModel;
import com.enterprise.mdm.modeling.service.ModelingService;
import com.enterprise.mdm.rule.dto.DryRunReportDto;
import com.enterprise.mdm.rule.dto.ValidationJobRequest;
import com.enterprise.mdm.rule.entity.MdmBusinessRule;
import com.enterprise.mdm.rule.entity.MdmValidationJob;
import com.enterprise.mdm.rule.service.RuleCompilerService;
import com.enterprise.mdm.rule.service.RuleEngineService;
import com.enterprise.mdm.rule.service.ValidationJobService;
import com.enterprise.mdm.system.service.SystemService;
import com.enterprise.mdm.version.entity.MdmModelVersion;
import com.enterprise.mdm.version.service.VersionService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.math.BigDecimal;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(classes = MdmApplication.class)
@AutoConfigureMockMvc
class MdmEndToEndIntegrationTest {

    @Autowired
    private ModelingService modelingService;

    @Autowired
    private VersionService versionService;

    @Autowired
    private ExplorerService explorerService;

    @Autowired
    private RuleEngineService ruleEngineService;

    @Autowired
    private RuleCompilerService ruleCompilerService;

    @Autowired
    private ValidationJobService validationJobService;

    @Autowired
    private IntegrationService integrationService;

    @Autowired
    private SystemService systemService;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MockMvc mockMvc;

    @Test
    void testFullMdmLifecycle() {
        // 清理可能残留的测试记录，保证可重复执行
        jdbcTemplate.update("DELETE FROM mdm_product_product WHERE version_id = 'prd-v1' AND code IN ('BK-TEST-999', 'IMP-NEW-01')");
        jdbcTemplate.update("DELETE FROM mdm_product_product_tr WHERE version_id = 'prd-v1' AND member_code IN ('BK-TEST-999', 'IMP-NEW-01')");
        jdbcTemplate.update("DELETE FROM mdm_version_flag WHERE model_key = 'Product' AND (flag_name = 'Q4_Snapshot' OR version_id IN (SELECT id FROM mdm_model_version WHERE model_key = 'Product' AND name = 'VERSION_2026_Q4_SNAP'))");
        for (String tbl : List.of("mdm_product_product", "mdm_product_productcategory", "mdm_product_productsubcategory", "mdm_product_color", "mdm_product_style", "mdm_product_class", "mdm_product_country", "mdm_product_currency", "mdm_product_unitofmeasure", "mdm_product_productline", "mdm_product_yesnoindicator")) {
            jdbcTemplate.update("DELETE FROM " + tbl + " WHERE version_id IN (SELECT id FROM mdm_model_version WHERE model_key = 'Product' AND name = 'VERSION_2026_Q4_SNAP')");
        }
        jdbcTemplate.update("DELETE FROM mdm_model_version WHERE model_key = 'Product' AND name = 'VERSION_2026_Q4_SNAP'");

        // 1. 验证初始种子模型与数据加载
        List<ModelDetailDto> models = modelingService.listAllModelsWithDetails();
        assertTrue(models.size() >= 2);
        PageResult<Map<String, Object>> products = explorerService.queryMembers(
                "Product", "Product", "prd-v1", null, null, null, false, 1, 10
        );
        assertTrue(products.getTotal() > 0, "Product sample data should be seeded");

        // 2. 验证动态新增属性自动执行 DDL 加列 & Codegen 4 大制品
        MdmAttribute warrantyAttr = new MdmAttribute();
        warrantyAttr.setName("WarrantyMonths");
        warrantyAttr.setLabel("质保月数");
        warrantyAttr.setKind("free");
        warrantyAttr.setDataType("Number");
        warrantyAttr.setAttrGroup("扩展属性");
        modelingService.addOrUpdateAttribute("Product", "Product", warrantyAttr);

        Map<String, String> codegen = modelingService.generateCodeArtifacts("Product", "Product");
        assertTrue(codegen.get("ddlSql").contains("warrantymonths"));
        assertTrue(codegen.get("typescriptInterface").contains("WarrantyMonths?: number"));
        assertTrue(codegen.get("javaEntity").contains("warrantyMonths"));
        assertTrue(codegen.get("openApiYaml").contains("openapi: 3.0.3"));

        // 3. 验证动态 Aviator 规则新增、热更新与 Dry-Run 试跑
        MdmBusinessRule aviatorRule = new MdmBusinessRule();
        aviatorRule.setId("BR-TEST-AVIATOR");
        aviatorRule.setModelKey("Product");
        aviatorRule.setEntityKey("Product");
        aviatorRule.setName("标准成本不得高于建议零售价 (Aviator)");
        aviatorRule.setPriority(5);
        aviatorRule.setPattern("CONDITIONAL_LOGIC");
        aviatorRule.setActionType("BLOCK");
        aviatorRule.setActionField("StandardCost");
        aviatorRule.setAviatorExpr("StandardCost == nil || MSRP == nil || StandardCost <= MSRP");
        aviatorRule.setActionMessage("标准成本(StandardCost)不得大于建议零售价(MSRP)");
        ruleEngineService.saveRule(aviatorRule);

        DryRunReportDto dryRun = ruleEngineService.dryRunRule(aviatorRule, "prd-v1");
        assertTrue(dryRun.getTotalScanned() > 0);

        // 4. 验证成员保存：自动清洗(TRIM_UPPER) + 规则拦截 + 修正后成功落库与事务 Diff 审计
        MemberSaveRequest badReq = new MemberSaveRequest();
        badReq.setCode("  bk-test-999  ");
        badReq.setName("Test Carbon Bike");
        badReq.setAttributes(Map.of(
                "ProductSubCategory", "1 {Mountain Bikes}",
                "FinishedGoodIndicator", "Y {Yes}",
                "SafetyStockLevel", 0,
                "StandardCost", 500,
                "MSRP", 1200
        ));
        Map<String, Object> blockedRes = explorerService.saveMember("Product", "Product", "prd-v1", badReq);
        assertEquals(false, blockedRes.get("saved"), "Should be blocked because SafetyStockLevel == 0 for FinishedGood");

        badReq.setAttributes(Map.of(
                "ProductSubCategory", "1 {Mountain Bikes}",
                "FinishedGoodIndicator", "Y {Yes}",
                "SafetyStockLevel", 200,
                "ReorderPoint", 100,
                "StandardCost", 500,
                "MSRP", 1200,
                "WarrantyMonths", 24
        ));
        Map<String, Object> savedRes = explorerService.saveMember("Product", "Product", "prd-v1", badReq);
        assertEquals(true, savedRes.get("saved"));
        @SuppressWarnings("unchecked")
        Map<String, Object> savedRecord = (Map<String, Object>) savedRes.get("record");
        assertEquals("BK-TEST-999", savedRecord.get("Code"), "Code should be auto-trimmed and uppercased");

        List<Map<String, Object>> txs = explorerService.listTransactions("Product", "Product", "prd-v1", "BK-TEST-999");
        assertFalse(txs.isEmpty(), "Transaction log should be recorded");

        // 5. 验证派生层级树查询（含 leafCodes / displayName / isLeaf）
        List<Map<String, Object>> tree = explorerService.buildDerivedHierarchyTree("Product", "dh_prd_cat", "prd-v1");
        assertFalse(tree.isEmpty());
        assertNotNull(tree.get(0).get("displayName"));
        assertNotNull(tree.get(0).get("leafCodes"));

        // 6. 验证暂存导入批次 -> 异常行在线修正 -> 合并入库 -> 订阅视图脱敏查询
        MdmImportBatch batch = integrationService.stageRecords(
                List.of(Map.of(
                        "Code", "IMP-NEW-01",
                        "Name", "Imported Helmet",
                        "ProductSubCategory", "38 {Parts & Components}",
                        "FinishedGoodIndicator", "Y {Yes}",
                        "SafetyStockLevel", 0,
                        "MSRP", 199
                )),
                "Product", "Product", "prd-v1", "ERP", "admin"
        );
        assertEquals(1, batch.getErrorCount());
        List<MdmStagingRow> stagingRows = integrationService.listStagingRows(batch.getId());
        MdmStagingRow fixed = integrationService.fixAndRevalidateRow(stagingRows.get(0).getId(), Map.of(
                "Code", "IMP-NEW-01",
                "Name", "Imported Helmet",
                "ProductSubCategory", "38 {Parts & Components}",
                "FinishedGoodIndicator", "Y {Yes}",
                "SafetyStockLevel", 50,
                "ReorderPoint", 20,
                "StandardCost", 88,
                "MSRP", 199
        ));
        assertEquals("VALID", fixed.getImportStatus());

        MdmImportBatch merged = integrationService.mergeBatchToMaster(batch.getId(), "admin");
        assertEquals("MERGED", merged.getStatus());

        Map<String, Object> viewData = integrationService.querySubscriptionViewData("vw_mdm_prd_erp_active");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> viewRecords = (List<Map<String, Object>>) viewData.get("records");
        assertFalse(viewRecords.isEmpty());
        assertEquals("****.**", viewRecords.get(0).get("StandardCost"), "StandardCost should be masked in subscription view");

        // 7. 验证版本快照复制与旗标切换
        MdmModelVersion copiedVer = versionService.copyVersion("prd-v1", "VERSION_2026_Q4_SNAP", "Q4 快照", "admin");
        assertEquals("Open", copiedVer.getStatus());
        versionService.bindFlag("Product", "Q4_Snapshot", copiedVer.getId(), "Q4 测试旗标", "admin");

        // 8. 验证登录与组织权限
        Map<String, Object> loginRes = systemService.login("admin", "admin123");
        assertNotNull(loginRes.get("token"));
    }

    @Test
    void testModelingFullCrudCloneCollectionsAndDictionary() {
        // 清理可能残留的测试模型
        safeDeleteModel("TestModelA");
        safeDeleteModel("TestModelA_Clone");

        // 1. 新建模型（自动创建默认 Main 实体、物理表、VERSION_1 与 Current 旗标）
        MdmModel modelReq = new MdmModel();
        modelReq.setModelKey("TestModelA");
        modelReq.setName("TestModelA");
        modelReq.setCnName("测试模型A");
        modelReq.setDescription("自动化集成测试模型");
        ModelDetailDto created = modelingService.createModelWithDefaults(modelReq, "admin");
        assertEquals("TestModelA", created.getModelKey());
        assertEquals(1, created.getEntities().size());
        assertEquals("Main", created.getEntities().get(0).getEntityType());
        assertFalse(versionService.listVersions("TestModelA").isEmpty());

        // 2. 更新模型基础信息
        MdmModel updModel = new MdmModel();
        updModel.setCnName("测试模型A-已更新");
        updModel.setDescription("更新描述");
        ModelDetailDto updatedModel = modelingService.updateModel("TestModelA", updModel);
        assertEquals("测试模型A-已更新", updatedModel.getCnName());

        // 3. 实体 CRUD + Main 唯一性守卫
        EntityDetailDto dupMain = new EntityDetailDto();
        dupMain.setEntityKey("SecondMain");
        dupMain.setName("SecondMain");
        dupMain.setCnName("非法第二个主实体");
        dupMain.setEntityType("Main");
        assertThrows(MdmException.class, () -> modelingService.createEntityStrict("TestModelA", dupMain));

        EntityDetailDto subEnt = new EntityDetailDto();
        subEnt.setEntityKey("Category");
        subEnt.setName("Category");
        subEnt.setCnName("分类字典");
        subEnt.setEntityType("Reference");
        modelingService.createEntityStrict("TestModelA", subEnt);

        EntityDetailDto updSub = new EntityDetailDto();
        updSub.setCnName("产品分类字典");
        updSub.setAuditLog(true);
        modelingService.updateEntity("TestModelA", "Category", updSub);

        // 4. 属性 CRUD + 重命名物理列 + 排序 + 删除保护
        MdmAttribute a1 = new MdmAttribute();
        a1.setName("CatRef");
        a1.setLabel("所属分类");
        a1.setKind("domain");
        a1.setDataType("Domain");
        a1.setDomainModel("TestModelA");
        a1.setDomainEntity("Category");
        modelingService.createAttributeStrict("TestModelA", "TestModelA", a1);

        MdmAttribute a2 = new MdmAttribute();
        a2.setName("TempCol");
        a2.setLabel("临时列");
        a2.setKind("free");
        a2.setDataType("Text");
        modelingService.createAttributeStrict("TestModelA", "TestModelA", a2);

        // 重命名属性并验证物理列同步改名
        MdmAttribute renameReq = new MdmAttribute();
        renameReq.setName("RenamedCol");
        renameReq.setLabel("重命名列");
        modelingService.updateAttribute("TestModelA", "TestModelA", "TempCol", renameReq);

        // 拖拽排序
        modelingService.reorderAttributes("TestModelA", "TestModelA", List.of("Code", "Name", "RenamedCol", "CatRef", "Status"));
        // 禁止删除 Code/Name
        assertThrows(MdmException.class, () -> modelingService.deleteAttribute("TestModelA", "TestModelA", "Code"));
        // 正常删除自定义属性
        modelingService.deleteAttribute("TestModelA", "TestModelA", "RenamedCol");

        // 5. 派生层级保存与删除
        ModelDetailDto.DerivedHierarchyDto dhReq = new ModelDetailDto.DerivedHierarchyDto();
        dhReq.setCode("DH_TEST");
        dhReq.setName("测试分类层级");
        dhReq.setAnchorNullRecursions(true);
        MdmDerivedHierarchyLevel lvl1 = new MdmDerivedHierarchyLevel();
        lvl1.setLevelNo(1);
        lvl1.setEntityKey("Category");
        MdmDerivedHierarchyLevel lvl2 = new MdmDerivedHierarchyLevel();
        lvl2.setLevelNo(2);
        lvl2.setEntityKey("TestModelA");
        lvl2.setForeignKeyAttr("CatRef");
        dhReq.setLevels(List.of(lvl1, lvl2));
        modelingService.saveDerivedHierarchy("TestModelA", dhReq);

        ModelDetailDto afterDh = modelingService.getModelDetail("TestModelA");
        assertEquals(1, afterDh.getDerivedHierarchies().size());
        String dhId = afterDh.getDerivedHierarchies().get(0).getId();

        // 6. 模型克隆 & 导出字典
        ModelDetailDto cloned = modelingService.cloneModel(
                "TestModelA", "TestModelA_Clone", "TestModelA_Clone", "测试模型A克隆", "克隆模型描述", "admin"
        );
        assertEquals("TestModelA_Clone", cloned.getModelKey());
        assertEquals(2, cloned.getEntities().size());
        assertEquals(1, cloned.getDerivedHierarchies().size());

        Map<String, Object> dict = modelingService.exportModelDictionary("TestModelA");
        assertEquals("TestModelA", dict.get("modelKey"));
        assertNotNull(dict.get("entities"));

        // 7. 集合 CRUD + 成员穿梭 + 嵌套环检测 + 行内权重 + 移除 + CSV 导出
        MdmCollection colAReq = new MdmCollection();
        colAReq.setModelKey("TestModelA");
        colAReq.setEntityKey("TestModelA");
        colAReq.setCode("COL_A");
        colAReq.setName("集合A");
        colAReq.setOwner("admin");
        Map<String, Object> colA = modelingService.saveCollection(colAReq, null);

        MdmCollection colBReq = new MdmCollection();
        colBReq.setModelKey("TestModelA");
        colBReq.setEntityKey("TestModelA");
        colBReq.setCode("COL_B");
        colBReq.setName("集合B");
        colBReq.setOwner("admin");
        Map<String, Object> colB = modelingService.saveCollection(colBReq, null);

        String colAId = String.valueOf(colA.get("id"));
        String colBId = String.valueOf(colB.get("id"));

        MdmCollectionMember mChildCol = new MdmCollectionMember();
        mChildCol.setMemberCode("COL_B");
        mChildCol.setMemberName("集合B 集合");
        mChildCol.setChildType(3);
        mChildCol.setWeight(new BigDecimal("0.50"));

        MdmCollectionMember mLeaf = new MdmCollectionMember();
        mLeaf.setMemberCode("ITEM-01");
        mLeaf.setMemberName("测试叶成员");
        mLeaf.setChildType(1);
        mLeaf.setWeight(new BigDecimal("0.80"));

        // A 包含 B (childType=3) 和一个叶成员
        modelingService.updateCollectionMembers("TestModelA", "TestModelA", colAId, List.of(mChildCol, mLeaf));

        // B 若再包含 A 必须触发环检测拒绝
        MdmCollectionMember cycleMember = new MdmCollectionMember();
        cycleMember.setMemberCode("COL_A");
        cycleMember.setMemberName("集合A 集合");
        cycleMember.setChildType(3);
        cycleMember.setWeight(BigDecimal.ONE);
        assertThrows(MdmException.class, () -> modelingService.updateCollectionMembers("TestModelA", "TestModelA", colBId, List.of(cycleMember)));

        // 行内更新权重 & 越界拦截
        modelingService.updateCollectionMemberWeight("TestModelA", "TestModelA", colAId, "ITEM-01", new BigDecimal("0.65"));
        assertThrows(MdmException.class, () -> modelingService.updateCollectionMemberWeight("TestModelA", "TestModelA", colAId, "ITEM-01", new BigDecimal("1.50")));

        // 导出 CSV
        String colCsv = modelingService.exportCollectionsCsv("TestModelA", "TestModelA");
        assertTrue(colCsv.contains("COL_A"));
        assertTrue(colCsv.contains("COL_B"));

        // 移除单个成员 & 删除集合
        modelingService.removeCollectionMember("TestModelA", "TestModelA", colAId, "ITEM-01");
        modelingService.deleteCollection("TestModelA", "TestModelA", colBId);
        modelingService.deleteCollection("TestModelA", "TestModelA", colAId);

        // 8. 删除派生层级、删除辅助实体、拒绝删除 Main 实体、最后清理测试模型
        modelingService.deleteDerivedHierarchy("TestModelA", dhId);
        assertThrows(MdmException.class, () -> modelingService.deleteEntity("TestModelA", "TestModelA"));
        modelingService.deleteEntity("TestModelA", "Category");
        modelingService.deleteModel("TestModelA_Clone");
        modelingService.deleteModel("TestModelA");
    }

    @Test
    void testRuleStudioAdvancedAndExplorerAdvancedEndpoints() throws Exception {
        // 清理可能残留测试数据
        jdbcTemplate.update("DELETE FROM mdm_product_product WHERE version_id = 'prd-v1' AND code IN ('ADV-E2E-01', 'ADV-E2E-02')");
        jdbcTemplate.update("DELETE FROM mdm_product_product_tr WHERE version_id = 'prd-v1' AND member_code IN ('ADV-E2E-01', 'ADV-E2E-02')");
        jdbcTemplate.update("DELETE FROM mdm_product_product_an WHERE version_id = 'prd-v1' AND member_code IN ('ADV-E2E-01', 'ADV-E2E-02')");

        // 1. 测试规则 AI 自然语言解析 + 双通道预览 + 克隆 + 筛选 + AUTO_FILL Dry-Run + test-sample(draftRule) + revalidate
        Map<String, Object> aiRes = ruleCompilerService.parseNaturalLanguageRule(
                "Product", "Product", "当成品标识等于Y时，安全库存必须大于0"
        );
        assertNotNull(aiRes.get("generatedRule"));
        assertNotNull(aiRes.get("testSamples"));
        assertNotNull(aiRes.get("preview"));
        MdmBusinessRule aiRule = (MdmBusinessRule) aiRes.get("generatedRule");
        Map<String, Object> preview = ruleCompilerService.previewRule(aiRule);
        assertNotNull(preview.get("jsonLogicAst"));
        assertNotNull(preview.get("sqlPreview"));
        assertNotNull(preview.get("summary"));

        // 单条 draftRule test-sample
        Map<String, Object> sampleOut = ruleEngineService.testSample(
                "Product", "Product", "prd-v1",
                Map.of("Code", "S1", "Name", "Sample", "FinishedGoodIndicator", "Y {Yes}", "SafetyStockLevel", 0),
                aiRule
        );
        assertEquals(1, sampleOut.get("evaluatedCount"));
        assertTrue(((Number) sampleOut.get("blockCount")).intValue() >= 1);

        // 规则克隆为 Draft 再删除
        List<MdmBusinessRule> prdRules = ruleEngineService.listRules("Product", "Product", null, "Published", null);
        assertFalse(prdRules.isEmpty());
        MdmBusinessRule clonedRule = ruleEngineService.cloneRule(prdRules.get(0).getId());
        assertEquals("Draft", clonedRule.getStatus());
        assertEquals(false, clonedRule.getEnabled());
        ruleEngineService.softDeleteRule(clonedRule.getId());

        // 验证 AUTO_FILL 规则 Dry-Run
        MdmBusinessRule autoFillDraft = new MdmBusinessRule();
        autoFillDraft.setModelKey("Product");
        autoFillDraft.setEntityKey("Product");
        autoFillDraft.setName("自动覆写测试");
        autoFillDraft.setPattern("AUTO_FILL");
        autoFillDraft.setAutoFillConfig("{\"targetField\":\"Code\",\"strategy\":\"OVERWRITE\",\"fillValue\":\"CLEANED-CODE\"}");
        DryRunReportDto afReport = ruleEngineService.dryRunRule(autoFillDraft, "prd-v1");
        assertTrue(afReport.isAutoFill());
        assertTrue(afReport.getAffectedMemberCount() > 0);

        // 全实体重算 revalidate 并检查回写 violationCount
        Map<String, Object> revalSummary = ruleEngineService.revalidateEntityVersion("Product", "Product", "prd-v1");
        assertTrue(((Number) revalSummary.get("total")).intValue() > 0);

        // 2. 测试 Explorer 高级能力：CREATE 查重、更新、单条重算、批注计数、事务回滚、高级 12 算子查询、options、批量软删/恢复、CSV 导出
        MemberSaveRequest create1 = new MemberSaveRequest();
        create1.setMode("CREATE");
        create1.setCode("ADV-E2E-01");
        create1.setName("高级测试产品1");
        create1.setAttributes(Map.of(
                "ProductSubCategory", "1 {Mountain Bikes}",
                "FinishedGoodIndicator", "Y {Yes}",
                "SafetyStockLevel", 120,
                "ReorderPoint", 60,
                "StandardCost", 300,
                "MSRP", 899
        ));
        Map<String, Object> res1 = explorerService.saveMember("Product", "Product", "prd-v1", create1);
        assertEquals(true, res1.get("saved"));
        @SuppressWarnings("unchecked")
        String muid1 = String.valueOf(((Map<String, Object>) res1.get("record")).get("$MemberMuid$"));

        // CREATE 模式下同编码必须拒绝
        assertThrows(MdmException.class, () -> explorerService.saveMember("Product", "Product", "prd-v1", create1));

        // 修改价格产生 UPDATE 事务（含 snapshot_before）
        MemberSaveRequest upd1 = new MemberSaveRequest();
        upd1.setMode("UPDATE");
        upd1.setMuid(muid1);
        upd1.setCode("ADV-E2E-01");
        upd1.setName("高级测试产品1-改名");
        upd1.setAttributes(Map.of("MSRP", 999));
        explorerService.saveMember("Product", "Product", "prd-v1", upd1);

        // 添加批注
        explorerService.addAnnotation("Product", "Product", "prd-v1", Map.of(
                "memberCode", "ADV-E2E-01", "author", "tester", "content", "价格调整核准"
        ));

        // 单条成员立即重算校验
        Map<String, Object> singleReval = explorerService.revalidateSingleMember("Product", "Product", "prd-v1", muid1, "tester");
        assertNotNull(singleReval.get("record"));

        // 高级组合查询（gte + eq + 排序 + 批注数）
        MemberQueryRequest qReq = new MemberQueryRequest();
        qReq.setVersionId("prd-v1");
        qReq.setAdvFilterLogic("AND");
        MemberQueryRequest.AdvCondition c1 = new MemberQueryRequest.AdvCondition();
        c1.setField("Code");
        c1.setOp("eq");
        c1.setValue("ADV-E2E-01");
        MemberQueryRequest.AdvCondition c2 = new MemberQueryRequest.AdvCondition();
        c2.setField("MSRP");
        c2.setOp("gte");
        c2.setValue("900");
        qReq.setAdvConditions(List.of(c1, c2));
        qReq.setSortField("MSRP");
        qReq.setSortOrder("desc");
        PageResult<Map<String, Object>> qRes = explorerService.queryMembers("Product", "Product", qReq);
        assertEquals(1, qRes.getTotal());
        assertEquals(1L, ((Number) qRes.getRecords().get(0).get("$AnnotationCount$")).longValue());

        // 事务一键回滚到修改前快照
        List<Map<String, Object>> txList = explorerService.listTransactions("Product", "Product", "prd-v1", "ADV-E2E-01");
        Map<String, Object> updateTx = txList.stream()
                .filter(t -> "UPDATE".equals(t.get("action")))
                .findFirst().orElseThrow();
        Map<String, Object> rbRes = explorerService.rollbackTransaction("Product", "Product", "prd-v1", String.valueOf(updateTx.get("id")), "tester");
        assertEquals(true, rbRes.get("rolledBack"));
        @SuppressWarnings("unchecked")
        Map<String, Object> rolledRecord = (Map<String, Object>) rbRes.get("record");
        assertEquals("高级测试产品1", rolledRecord.get("Name"));

        // 轻量外键 options 列表（不传 versionId 自动解析 Current）
        List<Map<String, Object>> opts = explorerService.listMemberOptions("Product", "ProductSubCategory", null, null, null);
        assertFalse(opts.isEmpty());
        assertTrue(String.valueOf(opts.get(0).get("label")).contains("{"));

        // 批量软删 -> 回收站 onlyDeleted 检索 -> 批量恢复
        explorerService.batchSetMemberDeleted("Product", "Product", "prd-v1", List.of(muid1), true, "tester");
        PageResult<Map<String, Object>> binRes = explorerService.queryMembers(
                "Product", "Product", "prd-v1", null, "ADV-E2E-01", null, false, true, 1, 10
        );
        assertEquals(1, binRes.getTotal());
        explorerService.batchSetMemberDeleted("Product", "Product", "prd-v1", List.of(muid1), false, "tester");

        // CSV 导出
        String membersCsv = explorerService.exportMembersCsv("Product", "Product", qReq);
        assertTrue(membersCsv.contains("编码(Code)"));

        // 3. MockMvc HTTP 契约验证：确认 JSONB 字段已序列化为原生 JSON 对象/数组而非转义字符串
        mockMvc.perform(get("/api/v1/rules").param("modelKey", "Product").param("entityKey", "Product"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data").isArray());

        mockMvc.perform(post("/api/v1/rules/ai-parse")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"modelKey\":\"Product\",\"entityKey\":\"Product\",\"prompt\":\"标准成本必须小于等于建议零售价\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.generatedRule.conditionalAssertion").isMap())
                .andExpect(jsonPath("$.data.preview.sqlPreview").isString());

        mockMvc.perform(post("/api/v1/explorer/models/Product/entities/Product/members/query")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"versionId\":\"prd-v1\",\"page\":1,\"size\":5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.records[0]['$MemberMuid$']").isString())
                .andExpect(jsonPath("$.data.records[0]['$AnnotationCount$']").isNumber());

        // 清理测试成员
        jdbcTemplate.update("DELETE FROM mdm_product_product WHERE version_id = 'prd-v1' AND code IN ('ADV-E2E-01', 'ADV-E2E-02')");
        jdbcTemplate.update("DELETE FROM mdm_product_product_tr WHERE version_id = 'prd-v1' AND member_code IN ('ADV-E2E-01', 'ADV-E2E-02')");
        jdbcTemplate.update("DELETE FROM mdm_product_product_an WHERE version_id = 'prd-v1' AND member_code IN ('ADV-E2E-01', 'ADV-E2E-02')");
    }

    @Test
    void testGovernanceActiveStatusValidationGateAndDataImportStaging() throws Exception {
        safeDeleteModel("GovTestModel");

        // 1. 创建测试模型，验证 stagingTableName 派生与 active_status 列
        MdmModel mReq = new MdmModel();
        mReq.setModelKey("GovTestModel");
        mReq.setName("GovTestModel");
        mReq.setCnName("治理闭环测试模型");
        mReq.setDescription("验证 active_status、全量校验门禁与数据导入");
        ModelDetailDto model = modelingService.createModelWithDefaults(mReq, "tester");
        EntityDetailDto mainEnt = model.getEntities().get(0);
        assertNotNull(mainEnt.getStagingTableName());
        assertTrue(mainEnt.getStagingTableName().startsWith("stg_"));

        MdmModelVersion ver = versionService.listVersions("GovTestModel").get(0);

        // 2. 创建成员并验证 active_status 启停与 is_deleted 软删除语义隔离
        MemberSaveRequest saveReq = new MemberSaveRequest();
        saveReq.setMode("CREATE");
        saveReq.setCode("GOV-001");
        saveReq.setName("治理测试成员1");
        saveReq.setActiveStatus(true);
        Map<String, Object> saved = explorerService.saveMember("GovTestModel", mainEnt.getEntityKey(), ver.getId(), saveReq);
        assertEquals(true, saved.get("saved"));
        @SuppressWarnings("unchecked")
        Map<String, Object> rec = (Map<String, Object>) saved.get("record");
        String muid = String.valueOf(rec.get("$MemberMuid$"));
        assertEquals(Boolean.TRUE, rec.get("active_status"));

        // 停用成员（非软删除）
        explorerService.setMemberActiveStatus("GovTestModel", mainEnt.getEntityKey(), ver.getId(), muid, false, "tester");
        MemberQueryRequest qInactive = new MemberQueryRequest();
        qInactive.setVersionId(ver.getId());
        qInactive.setActiveStatus(false);
        var inactiveRes = explorerService.queryMembers("GovTestModel", mainEnt.getEntityKey(), qInactive);
        assertEquals(1, inactiveRes.getTotal());
        assertEquals(Boolean.FALSE, inactiveRes.getRecords().get(0).get("active_status"));

        // 3. 验证封版门禁：未通过全模型校验前禁止 commit
        versionService.lockVersion(ver.getId());
        assertThrows(MdmException.class, () -> versionService.commitVersion(ver.getId()));

        // 运行 MODEL 级全量校验 -> AllowVersionCommit = true -> 允许 commit
        ValidationJobRequest jobReq = new ValidationJobRequest();
        jobReq.setScope("MODEL");
        jobReq.setModelKey("GovTestModel");
        jobReq.setVersionId(ver.getId());
        jobReq.setIncludeL1(true);
        jobReq.setApplyAutoFill(false);
        jobReq.setTriggerSource("VERSION_MODEL");
        jobReq.setOperator("tester");
        MdmValidationJob job = validationJobService.executeJob(jobReq);
        assertEquals(0, job.getFailedCount());
        assertTrue(job.getTotalMembers() >= 1);

        MdmModelVersion afterVal = versionService.requireVersion(ver.getId());
        assertEquals("Succeeded", afterVal.getValidationStatus());
        assertEquals(Boolean.TRUE, afterVal.getAllowCommit());

        // 解锁后验证 stg_* 暂存表预创建、批次预保存与读取处理（含 ImportType=1 新增 + ImportType=3 软删除）
        versionService.unlockVersion(ver.getId());
        String stgTable = mainEnt.getStagingTableName();
        Integer stgTableExists = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ?",
                Integer.class, stgTable
        );
        assertEquals(1, stgTableExists, "stg_* staging table should be pre-created with the entity");

        Map<String, Object> initRes = integrationService.initStagingBatch("GovTestModel", mainEnt.getEntityKey(), ver.getId(), "tester");
        MdmImportBatch etlBatch = (MdmImportBatch) initRes.get("batch");
        assertEquals("STAGING", etlBatch.getImportMethod());
        assertEquals("AWAITING_DATA", etlBatch.getStatus());
        assertTrue(String.valueOf(initRes.get("insertSql")).contains(etlBatch.getBatchNo()));

        jdbcTemplate.update(
                "INSERT INTO " + stgTable + " (batch_id, import_type, code, name) VALUES (?, 1, 'GOV-002', '暂存表新增成员'), (?, 3, 'GOV-001', '治理测试成员1')",
                etlBatch.getBatchNo(), etlBatch.getBatchNo()
        );

        etlBatch = integrationService.loadFromStagingTable(etlBatch.getId());
        assertEquals("STAGING", etlBatch.getImportMethod());
        assertEquals(2, etlBatch.getTotalCount());
        assertEquals(0, etlBatch.getErrorCount());
        MdmImportBatch merged = integrationService.mergeBatchToMaster(etlBatch.getId(), "tester", true);
        assertEquals("MERGED", merged.getStatus());
        assertEquals(2, merged.getMergedCount());

        // 合并后原版本因数据变动被标记为 Awaiting Revalidation，重新全模型校验并通过后封版
        MdmModelVersion afterMerge = versionService.requireVersion(ver.getId());
        assertEquals("Awaiting Revalidation", afterMerge.getValidationStatus());
        assertEquals(Boolean.FALSE, afterMerge.getAllowCommit());

        versionService.lockVersion(ver.getId());
        MdmValidationJob job2 = validationJobService.executeJob(jobReq);
        assertEquals(0, job2.getFailedCount());
        MdmModelVersion committed = versionService.commitVersion(ver.getId());
        assertEquals("Committed", committed.getStatus());

        // 清理批次与测试模型
        integrationService.deleteBatch(etlBatch.getId());
        safeDeleteModel("GovTestModel");
    }

    @Test
    void testDynamicTableNamingAndConflictValidation() {
        safeDeleteModel("TblRuleModel");
        try {
            MdmModel mReq = new MdmModel();
            mReq.setModelKey("TblRuleModel");
            mReq.setName("TableRuleModel");
            mReq.setCnName("表名规则测试模型");
            ModelDetailDto created = modelingService.createModelWithDefaults(mReq, "tester");
            EntityDetailDto mainEnt = created.getEntities().get(0);
            assertEquals("mdm_tblrulemodel_tblrulemodel", mainEnt.getTableName());
            assertEquals("stg_tblrulemodel_tblrulemodel", mainEnt.getStagingTableName());

            // 1. 默认自动派生表名
            EntityDetailDto autoEntReq = new EntityDetailDto();
            autoEntReq.setEntityKey("SupplierContact");
            autoEntReq.setName("SupplierContact");
            autoEntReq.setCnName("供应商联系人");
            autoEntReq.setEntityType("Extend");
            EntityDetailDto autoEnt = modelingService.createEntityStrict("TblRuleModel", autoEntReq);
            assertEquals("mdm_tblrulemodel_suppliercontact", autoEnt.getTableName());
            assertEquals("stg_tblrulemodel_suppliercontact", autoEnt.getStagingTableName());

            // 2. 手工覆盖表名并派生 stg_*
            EntityDetailDto customReq = new EntityDetailDto();
            customReq.setEntityKey("CustomAddr");
            customReq.setName("CustomAddress");
            customReq.setCnName("自定义地址");
            customReq.setTableName("mdm_tblrulemodel_addr_v2");
            customReq.setEntityType("Domain");
            EntityDetailDto customEnt = modelingService.createEntityStrict("TblRuleModel", customReq);
            assertEquals("mdm_tblrulemodel_addr_v2", customEnt.getTableName());
            assertEquals("stg_tblrulemodel_addr_v2", customEnt.getStagingTableName());

            // 3. 与现有实体物理表冲突：应拒绝创建且不残留元数据
            Map<String, Object> dupCheck = modelingService.checkTableNameAvailability("mdm_product_product", null, null);
            assertEquals(Boolean.FALSE, dupCheck.get("available"));
            EntityDetailDto dupReq = new EntityDetailDto();
            dupReq.setEntityKey("ConflictEntity");
            dupReq.setName("ConflictEntity");
            dupReq.setCnName("冲突实体");
            dupReq.setTableName("mdm_product_product");
            dupReq.setEntityType("Extend");
            assertThrows(MdmException.class, () -> modelingService.createEntityStrict("TblRuleModel", dupReq));
            assertThrows(MdmException.class, () -> modelingService.getEntityDetail("TblRuleModel", "ConflictEntity"));

            // 4. 与静态元数据表冲突：应拒绝创建
            Map<String, Object> staticCheck = modelingService.checkTableNameAvailability("mdm_model", null, null);
            assertEquals(Boolean.FALSE, staticCheck.get("available"));
            EntityDetailDto staticConflict = new EntityDetailDto();
            staticConflict.setEntityKey("StaticConflict");
            staticConflict.setName("StaticConflict");
            staticConflict.setCnName("静态表冲突");
            staticConflict.setTableName("mdm_model");
            staticConflict.setEntityType("Extend");
            assertThrows(MdmException.class, () -> modelingService.createEntityStrict("TblRuleModel", staticConflict));

            // 5. 修改模型或实体英文名称 name 不改变物理表名
            MdmModel updModel = new MdmModel();
            updModel.setName("RenamedModelEnglish");
            modelingService.updateModel("TblRuleModel", updModel);
            EntityDetailDto updEnt = new EntityDetailDto();
            updEnt.setName("RenamedSupplierContact");
            updEnt.setCnName("供应商联系人(改名)");
            updEnt.setEntityType("Extend");
            EntityDetailDto afterUpdate = modelingService.updateEntity("TblRuleModel", "SupplierContact", updEnt);
            assertEquals("mdm_tblrulemodel_suppliercontact", afterUpdate.getTableName());
            assertEquals("stg_tblrulemodel_suppliercontact", afterUpdate.getStagingTableName());
        } finally {
            safeDeleteModel("TblRuleModel");
        }
    }

    @Test
    void testSecurityEncryptionAndMasking() throws Exception {
        safeDeleteModel("SecurityTestModel");
        String createdApiKeyId = null;
        String createdTargetId = null;
        String createdViewId = null;
        try {
            // 1. 创建模型，设置 CONFIDENTIAL + encrypted + idcard 属性
            MdmModel mReq = new MdmModel();
            mReq.setModelKey("SecurityTestModel");
            mReq.setName("SecurityTestModel");
            mReq.setCnName("加密脱敏测试模型");
            modelingService.createModelWithDefaults(mReq, "admin");

            MdmAttribute idCardAttr = new MdmAttribute();
            idCardAttr.setName("IdCard");
            idCardAttr.setLabel("证件号");
            idCardAttr.setKind("free");
            idCardAttr.setDataType("Text");
            idCardAttr.setSecurityLevel("CONFIDENTIAL");
            idCardAttr.setEncrypted(true);
            idCardAttr.setMaskRule("idcard");
            modelingService.addOrUpdateAttribute("SecurityTestModel", "SecurityTestModel", idCardAttr);

            // 添加 IdCard 唯一性规则，验证加密列依然支持 UNIQUENESS_CHECK 查重
            MdmBusinessRule uniqRule = new MdmBusinessRule();
            uniqRule.setId("BR-SEC-IDCARD-UNIQ");
            uniqRule.setModelKey("SecurityTestModel");
            uniqRule.setEntityKey("SecurityTestModel");
            uniqRule.setName("证件号唯一性校验");
            uniqRule.setPriority(10);
            uniqRule.setPattern("UNIQUENESS_CHECK");
            uniqRule.setDimension("uniqueness");
            uniqRule.setActionType("BLOCK");
            uniqRule.setActionField("IdCard");
            uniqRule.setActionMessage("证件号在当前版本内不可重复");
            uniqRule.setUniquenessConfig("{\"fields\":[\"IdCard\"],\"normalization\":\"case_trim\"}");
            ruleEngineService.saveRule(uniqRule);

            MdmModelVersion ver = versionService.listVersions("SecurityTestModel").get(0);

            // 2. 插入成员，验证物理表密文与盲索引列
            MemberSaveRequest req = new MemberSaveRequest();
            req.setMode("CREATE");
            req.setCode("SEC-001");
            req.setName("安全测试成员");
            req.setAttributes(Map.of("IdCard", "110105199003071234"));
            Map<String, Object> saveRes = explorerService.saveMember("SecurityTestModel", "SecurityTestModel", ver.getId(), req);
            assertEquals(true, saveRes.get("saved"));
            @SuppressWarnings("unchecked")
            String secMuid = String.valueOf(((Map<String, Object>) saveRes.get("record")).get("$MemberMuid$"));

            Map<String, Object> dbRec = jdbcTemplate.queryForMap(
                    "SELECT idcard, idcard_bidx FROM mdm_securitytestmodel_securitytestmodel WHERE code = 'SEC-001'"
            );
            String cipher = (String) dbRec.get("idcard");
            String bidx = (String) dbRec.get("idcard_bidx");
            assertNotNull(cipher);
            assertTrue(cipher.startsWith("ENC:v1:"), "Should be encrypted with AES-256-GCM envelope");
            assertFalse(cipher.contains("110105199003071234"), "Plaintext must never appear in storage column");
            assertNotNull(bidx, "Blind index should be generated");
            assertEquals(64, bidx.length(), "HMAC-SHA256 blind index should be 64 hex chars");

            // 3. 验证唯一性查重拦截重复证件号
            MemberSaveRequest dupReq = new MemberSaveRequest();
            dupReq.setMode("CREATE");
            dupReq.setCode("SEC-002");
            dupReq.setName("重复证件号成员");
            dupReq.setAttributes(Map.of("IdCard", "110105199003071234"));
            Map<String, Object> dupRes = explorerService.saveMember("SecurityTestModel", "SecurityTestModel", ver.getId(), dupReq);
            assertEquals(false, dupRes.get("saved"), "Duplicate encrypted IdCard should be blocked by UNIQUENESS_CHECK");

            // 4. 验证盲索引 eq 精确检索命中
            MemberQueryRequest eqReq = new MemberQueryRequest();
            eqReq.setVersionId(ver.getId());
            MemberQueryRequest.AdvCondition cond = new MemberQueryRequest.AdvCondition();
            cond.setField("IdCard");
            cond.setOp("eq");
            cond.setValue("110105199003071234");
            eqReq.setAdvConditions(List.of(cond));
            PageResult<java.util.Map<String, Object>> eqRes = explorerService.queryMembers("SecurityTestModel", "SecurityTestModel", eqReq);
            assertEquals(1, eqRes.getTotal(), "Blind index eq query should find exact encrypted member");

            // 5. MockMvc 模拟受限角色 (role-steward) 查询、导出 CSV、Diff 与防回写保护
            mockMvc.perform(post("/api/v1/explorer/models/SecurityTestModel/entities/SecurityTestModel/members/query")
                            .header("X-Mdm-Role-Id", "role-steward")
                            .header("X-Mdm-Username", "lisiqi")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"versionId\":\"" + ver.getId() + "\",\"page\":1,\"size\":10}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.records[0].IdCard").value("1101**********1234"))
                    .andExpect(jsonPath("$.data.records[0]['$MaskedFields$'][0]").value("IdCard"));

            String csvResp = mockMvc.perform(post("/api/v1/explorer/models/SecurityTestModel/entities/SecurityTestModel/members/export")
                            .header("X-Mdm-Role-Id", "role-steward")
                            .header("X-Mdm-Username", "lisiqi")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"versionId\":\"" + ver.getId() + "\"}"))
                    .andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString();
            assertTrue(csvResp.contains("1101**********1234"), "CSV export should mask confidential field");
            assertFalse(csvResp.contains("110105199003071234"), "CSV export must not leak plaintext");

            // 防回写覆盖保护：受限角色提交掩码值 + 修改名称，不得覆盖真实证件号
            String writeBackBody = "{\"mode\":\"UPDATE\",\"muid\":\"" + secMuid + "\",\"code\":\"SEC-001\",\"name\":\"安全测试成员-已改名\",\"attributes\":{\"IdCard\":\"1101**********1234\"}}";
            mockMvc.perform(post("/api/v1/explorer/models/SecurityTestModel/entities/SecurityTestModel/members")
                            .param("versionId", ver.getId())
                            .header("X-Mdm-Role-Id", "role-steward")
                            .header("X-Mdm-Username", "lisiqi")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(writeBackBody))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.saved").value(true));

            // 6. 单次揭秘 /reveal：无 unmask_view 权限 (role-fin) 返回 403；有权限 (role-steward) 返回原明文且写审计日志
            mockMvc.perform(post("/api/v1/explorer/models/SecurityTestModel/entities/SecurityTestModel/members/SEC-001/reveal")
                            .header("X-Mdm-Role-Id", "role-fin")
                            .header("X-Mdm-Username", "wangjg")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"versionId\":\"" + ver.getId() + "\",\"fieldName\":\"IdCard\",\"reason\":\"越权测试\"}"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value(403));

            mockMvc.perform(post("/api/v1/explorer/models/SecurityTestModel/entities/SecurityTestModel/members/SEC-001/reveal")
                            .header("X-Mdm-Role-Id", "role-steward")
                            .header("X-Mdm-Username", "lisiqi")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"versionId\":\"" + ver.getId() + "\",\"fieldName\":\"IdCard\",\"reason\":\"合规核验\"}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(200))
                    .andExpect(jsonPath("$.data.plainValue").value("110105199003071234"))
                    .andExpect(jsonPath("$.data.audited").value(true));

            List<SysAuditLog> unmaskLogs = systemService.listAuditLogs("UNMASK_VIEW", "SEC-001");
            assertFalse(unmaskLogs.isEmpty(), "UNMASK_VIEW audit log should be recorded");

            // 7. 订阅视图 + 消费端 API Key 哈希校验 + 推送凭证 AES 加密存储与掩码回显
            MdmSubscriptionView view = new MdmSubscriptionView();
            view.setId("vw-sec-test");
            view.setName("安全测试订阅视图");
            view.setViewCode("vw_mdm_sec_test");
            view.setModelKey("SecurityTestModel");
            view.setEntityKey("SecurityTestModel");
            view.setVersionFlag("Current");
            view.setFields("[\"Code\",\"Name\",\"IdCard\"]");
            view.setMaskedFields("[]");
            view.setSubscribers("[\"AuditSys\"]");
            view.setStatus("Active");
            integrationService.saveSubscriptionView(view);
            createdViewId = view.getId();

            java.util.Map<String, Object> keyRes = integrationService.createApiKey("AuditConsumer", List.of("vw_mdm_sec_test"));
            com.enterprise.mdm.integration.entity.MdmSubscriptionApiKey createdKeyObj =
                    (com.enterprise.mdm.integration.entity.MdmSubscriptionApiKey) keyRes.get("apiKey");
            createdApiKeyId = createdKeyObj.getId();
            String plainKey = String.valueOf(keyRes.get("plainKey"));
            assertTrue(plainKey.startsWith("mdm_ak_live_"));

            String storedHash = jdbcTemplate.queryForObject(
                    "SELECT key_hash FROM mdm_subscription_api_key WHERE id = ?",
                    String.class, createdApiKeyId
            );
            assertNotEquals(plainKey, storedHash, "API key must be stored as SHA-256 hash");
            assertEquals(64, storedHash.length());

            mockMvc.perform(get("/api/v1/integration/open/views/vw_mdm_sec_test")
                            .header("X-Mdm-Api-Key", plainKey))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(200))
                    .andExpect(jsonPath("$.data.records[0].IdCard").value("1101**********1234"));

            mockMvc.perform(get("/api/v1/integration/open/views/vw_mdm_sec_test")
                            .header("X-Mdm-Api-Key", "mdm_ak_live_invalid_key"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value(401));

            MdmPushTarget target = new MdmPushTarget();
            target.setId("pt-sec-test");
            target.setName("安全测试推送");
            target.setSystemType("BI");
            target.setProtocol("Webhook API");
            target.setEndpoint("https://example.internal/webhook");
            target.setViewCode("vw_mdm_sec_test");
            target.setFrequency("实时推送");
            target.setAuthType("BEARER");
            target.setAuthSecret("sk-live-secret-token-9876");
            MdmPushTarget savedTarget = integrationService.savePushTarget(target);
            createdTargetId = savedTarget.getId();
            assertNotNull(savedTarget.getAuthSecretMasked());
            assertFalse(savedTarget.getAuthSecretMasked().contains("sk-live-secret-token-9876"));

            String storedSecretCipher = jdbcTemplate.queryForObject(
                    "SELECT auth_secret_cipher FROM mdm_push_target WHERE id = ?",
                    String.class, createdTargetId
            );
            assertTrue(storedSecretCipher.startsWith("ENC:v1:"), "Push target secret must be AES-GCM encrypted");
        } finally {
            if (createdApiKeyId != null) {
                jdbcTemplate.update("DELETE FROM mdm_subscription_api_key WHERE id = ?", createdApiKeyId);
            }
            if (createdTargetId != null) {
                jdbcTemplate.update("DELETE FROM mdm_push_target WHERE id = ?", createdTargetId);
            }
            if (createdViewId != null) {
                jdbcTemplate.update("DELETE FROM mdm_subscription_view WHERE id = ?", createdViewId);
            }
            jdbcTemplate.update("DELETE FROM mdm_business_rule WHERE id = 'BR-SEC-IDCARD-UNIQ'");
            safeDeleteModel("SecurityTestModel");
        }
    }

    @Test
    void testFullSubscriptionDistributionLifecycle() throws Exception {
        String subId = null;
        String apiKeyId = null;
        String connId = null;
        try {
            // 1. 创建 Apache Kafka 连接器，校验 AES-GCM 密文落库并拒绝非 Kafka 类型
            String badConnBody = "{\"name\":\"TestRMQ\",\"brokerType\":\"RABBITMQ\",\"endpoints\":\"amqp://localhost:5672\"}";
            mockMvc.perform(post("/api/v1/integration/mq-connectors")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(badConnBody))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value(400));

            String kafkaBody = "{\"name\":\"E2E Kafka Bus\",\"brokerType\":\"KAFKA\",\"endpoints\":\"127.0.0.1:19092\",\"authType\":\"SASL_PLAIN\",\"username\":\"mdm_e2e\",\"secret\":\"kafka-secret-9999\",\"status\":\"Active\"}";
            MvcResult connRes = mockMvc.perform(post("/api/v1/integration/mq-connectors")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(kafkaBody))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.brokerType").value("KAFKA"))
                    .andExpect(jsonPath("$.data.secretMasked").exists())
                    .andReturn();
            connId = objectMapper.readTree(connRes.getResponse().getContentAsString()).at("/data/id").asText();
            String storedCipher = jdbcTemplate.queryForObject(
                    "SELECT secret_encrypted FROM mdm_mq_connector WHERE id = ?", String.class, connId);
            assertTrue(storedCipher.startsWith("ENC:v1:"), "MQ connector secret must be AES-GCM encrypted");

            // 2. 创建启用 Web API + Kafka MQ + DB View 的实体订阅服务
            String subBody = "{" +
                    "\"name\":\"E2E 物料三协议订阅\"," +
                    "\"viewCode\":\"vw_e2e_sub_full\"," +
                    "\"modelKey\":\"Product\"," +
                    "\"entityKey\":\"Product\"," +
                    "\"versionBindMode\":\"FLAG\"," +
                    "\"versionFlag\":\"Current\"," +
                    "\"objectType\":\"ENTITY\"," +
                    "\"format\":\"LEAF_CURRENT\"," +
                    "\"fields\":[\"Code\",\"Name\",\"StandardCost\",\"MSRP\"]," +
                    "\"maskedFields\":[\"StandardCost\"]," +
                    "\"protocols\":[\"WEB_API\",\"MQ\",\"DB_VIEW\"]," +
                    "\"mqConfig\":{\"connectorId\":\"" + connId + "\",\"topic\":\"mdm.e2e.product\",\"keyStrategy\":\"ENTITY_CODE\",\"triggers\":[\"MANUAL_REPLAY\"],\"maxRetries\":3}," +
                    "\"dbViewConfig\":{\"schemaName\":\"mdm_sub\",\"viewName\":\"vw_e2e_sub_full\",\"grantedDbRoles\":[\"etl_dw_reader\"],\"autoRebuildOnFlagSwitch\":true}," +
                    "\"status\":\"Active\"" +
                    "}";
            MvcResult subRes = mockMvc.perform(post("/api/v1/integration/subscription-views")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(subBody))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.viewCode").value("vw_e2e_sub_full"))
                    .andReturn();
            subId = objectMapper.readTree(subRes.getResponse().getContentAsString()).at("/data/id").asText();

            // 3. 验证 PostgreSQL mdm_sub 实时普通视图已真实创建并可直接 SELECT
            Long viewRowCnt = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM mdm_sub.vw_e2e_sub_full", Long.class);
            assertNotNull(viewRowCnt);
            assertTrue(viewRowCnt > 0, "Real-time DB View mdm_sub.vw_e2e_sub_full should return Product rows");

            mockMvc.perform(get("/api/v1/integration/subscription-views/" + subId + "/db-view/ddl"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.fullViewName").value("mdm_sub.vw_e2e_sub_full"))
                    .andExpect(jsonPath("$.data.ddlSql").value(org.hamcrest.Matchers.containsString("CREATE OR REPLACE VIEW mdm_sub.vw_e2e_sub_full")));

            // 4. 创建 API Key 绑定该订阅，验证 Open API 200 / 401 与实时调用审计日志入账
            String akBody = "{\"consumerName\":\"E2E-ERP\",\"consumerSystem\":\"SAP\",\"boundSubscriptionIds\":[\"" + subId + "\"],\"rateLimitQps\":150}";
            MvcResult akRes = mockMvc.perform(post("/api/v1/integration/api-keys")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(akBody))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.plainKey").exists())
                    .andReturn();
            JsonNode akJson = objectMapper.readTree(akRes.getResponse().getContentAsString()).at("/data");
            apiKeyId = akJson.at("/apiKey/id").asText();
            String plainKey = akJson.at("/plainKey").asText();

            // 缺少 Key -> 401
            mockMvc.perform(get("/api/v1/open/subscriptions/vw_e2e_sub_full"))
                    .andExpect(status().isUnauthorized());

            // 有效 Key -> 200 且 StandardCost 脱敏
            mockMvc.perform(get("/api/v1/open/subscriptions/vw_e2e_sub_full")
                            .header("X-API-Key", plainKey)
                            .param("page", "1")
                            .param("pageSize", "5"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.records[0].StandardCost").value("****.**"));

            // 审计日志应至少记录 2 条（401 + 200）
            mockMvc.perform(get("/api/v1/integration/subscription-views/" + subId + "/audit-logs"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.length()").value(org.hamcrest.Matchers.greaterThanOrEqualTo(2)));

            // 5. 触发一次真实 Kafka MQ 推送（测试环境 127.0.0.1:19092 不可达，应真实记录 DEAD 及失败原因）
            mockMvc.perform(post("/api/v1/integration/subscription-views/" + subId + "/mq-publish")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"eventType\":\"MANUAL_REPLAY\"}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.status").value("DEAD"))
                    .andExpect(jsonPath("$.data.errorMessage").exists())
                    .andExpect(jsonPath("$.data.topic").value("mdm.e2e.product"))
                    .andExpect(jsonPath("$.data.payloadJson.specversion").value("1.0"));

            // 6. 验证预置的 SCD2 与派生层级宽表订阅预览正常返回
            mockMvc.perform(get("/api/v1/integration/subscription-views/sub-2/preview"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.format").value("LEAF_SCD2"))
                    .andExpect(jsonPath("$.data.records[0].ScdVersion").value(1));
            mockMvc.perform(get("/api/v1/integration/subscription-views/sub-3/preview"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.format").value("DERIVED_LEVELS"))
                    .andExpect(jsonPath("$.data.total").value(org.hamcrest.Matchers.greaterThan(0)));
        } finally {
            if (subId != null) {
                try {
                    mockMvc.perform(delete("/api/v1/integration/subscription-views/" + subId));
                } catch (Exception ignored) {}
                jdbcTemplate.update("DELETE FROM mdm_sub_outbox WHERE subscription_id = ?", subId);
            }
            if (apiKeyId != null) {
                jdbcTemplate.update("DELETE FROM mdm_subscription_api_key WHERE id = ?", apiKeyId);
            }
            if (connId != null) {
                jdbcTemplate.update("DELETE FROM mdm_mq_connector WHERE id = ?", connId);
            }
        }
    }

    private void safeDeleteModel(String modelKey) {
        try {
            modelingService.deleteModel(modelKey);
        } catch (Exception ignored) {}
    }
}
