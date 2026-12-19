// Optional providers must be explicitly enabled. Missing/blank values are off.
export const zhihuRetrievalEnabled = () => process.env.ZHIHU_RETRIEVAL_ENABLED === 'true'
export const zhihuAskEnabled = () => process.env.ZHIHU_ASK_ENABLED === 'true'
